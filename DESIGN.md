# DESIGN.md — FixMyStreet System Architecture & Software Design

> **Project:** FixMyStreet — Civic Issue Reporting and Municipal Management Platform  
> **Course:** IT643 — Software Design and Testing | **Institution:** DAU  
> **Repository State:** Branch `main`, commit `086d6e9`

---

## 1. System Architecture & Modular Monolith Design

FixMyStreet uses a **client–server modular monolith** architecture organized into two npm workspaces (`client/` and `server/`):

- **Modular Monolith Backend (`server/src/`):** A single Express `4.21.2` application divided into **9 cohesive domain modules** (`auth`, `users`, `reports`, `departments`, `employee-applications`, `discussions`, `notifications`, `sla`, `analytics`), shared cross-cutting middleware (`server/src/shared/middleware/`), pure domain modules (`report.workflow.js`, `sla.calculator.js`), and an in-process SLA scheduler (`sla.scheduler.js`).
- **Single-Page Frontend (`client/src/`):** A React `18.3.1` + Vite `5.4.11` + Tailwind CSS `3.4.17` SPA communicating with Express exclusively through a centralized Axios client (`client/src/services/api.js`).
- **Persistence & External Storage:**
  - **MongoDB / MongoDB Atlas (`mongoose` `^8.9.5`):** Persists **10 domain collections** (`dns.setServers(['8.8.8.8', '1.1.1.1'])` in `db.js` resolves SRV lookups reliably on campus/Windows networks).
  - **Cloudinary (`^2.11.0`):** Stores report photos, user avatars, and resolution evidence images via server-side memory streams (`fixmystreet/reports`, `fixmystreet/avatars`) with compensating asset deletion on DB errors.
  - **Private Server Disk (`server/uploads/employee-docs`):** Stores uploaded Department Employee verification documents (`PDF`, `JPEG`, `PNG`, `WebP`) outside public static directories and streams them only through authorized controller endpoints.
  - **OpenStreetMap + Leaflet (`^1.9.4`) / `leaflet.markercluster` (`^2.0.0`):** Renders clustered civic complaint maps client-side.

### High-Level Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Frontend SPA (React 18 + Vite + Tailwind CSS)"]
        Router["App.jsx + ProtectedRoute (CITIZEN | DEPARTMENT_EMPLOYEE | ADMIN)"]
        Pages["Dashboards (Citizen, Department, Admin), Employee Register/Status, Profile, ReportDetails, Notifications"]
        Widgets["ComplaintMap, SlaManagementPanel, AnalyticsCharts, AdminEmployeeVerification, Discussion/Timeline/Evidence"]
        API["services/api.js (Axios + AuthContext Bearer JWT + Blob Streams)"]
        Router --> Pages
        Pages --> Widgets
        Pages --> API
        Widgets --> API
    end

    subgraph Server["Backend Modular Monolith (Node.js + Express 4.21)"]
        MW["Middleware: Helmet CSP/HSTS, CORS, Rate Limiters, authenticate, RBAC Guards, Multer + Magic Bytes, Zod validate"]
        Modules["9 Domain Modules: auth | users | departments | employee-applications | reports | discussions | notifications | sla | analytics"]
        Pure["Pure Domain: report.workflow.js & sla.calculator.js"]
        Sched["sla.scheduler.js (Startup catch-up + adaptive setTimeout + SchedulerLock)"]
        Err["Central errorHandler (AppError & Mongoose/Multer normalization)"]
        MW --> Modules
        Modules --> Pure
        Sched --> Modules
        Modules --> Err
    end

    subgraph Data["Persistence & External Services"]
        Mongo["MongoDB Atlas (10 Mongoose Collections)"]
        Cloud["Cloudinary Object Storage"]
        Disk["Private Local Disk (server/uploads/employee-docs)"]
        OSM["OpenStreetMap Tile Server"]
    end

    Widgets -->|"Tile Requests"| OSM
    API -->|"HTTPS REST (/api/v1/*, /api/*, /v1/*)"| MW
    Modules -->|"Mongoose ODM & $facet"| Mongo
    Modules -->|"Upload / Destroy Streams"| Cloud
    Modules -->|"Authorized Document Streaming"| Disk
```

---

## 2. Frontend Architecture (`client/src/`)

- **Routing & Guarding (`App.jsx`, `AuthContext.jsx`):**
  - Public routes: `/`, `/login`, `/register`, `/employee/register`.
  - Applicant & shared routes (`allowApplicant={true}`): `/employee/application-status`, `/profile`, `/notifications`.
  - Role-locked routes (`ProtectedRoute`): `/dashboard` & `/reports/new` (`CITIZEN`), `/department` (`APPROVED` active `DEPARTMENT_EMPLOYEE`), `/admin` (`ADMIN`), and shared `/reports/:id` (`ReportDetails.jsx` enforces backend role/department ownership).
  - `AuthContext` manages `{ user, token }` in `localStorage`, refreshes profile via `/v1/auth/me`, exposes `isAdmin`, `isCitizen`, `isEmployee`, `isPendingApplicant`, and `isRejectedApplicant`, and computes landing routes via `getHomeRouteForUser(user)`.
- **Centralized HTTP Client (`client/src/services/api.js`):**
  - Attaches `Authorization: Bearer <token>`, redirects to `/login` on `401` (except inline wrong-password feedback on `/users/me/password`), configures `Content-Type: undefined` for multipart `FormData`, and configures `responseType: 'blob'` for CSV exports, PDF exports, and private employee verification document previews/downloads.
- **UI Module Decomposition:**
  - `AdminDashboard.jsx` switches between five tabs (`TABLE`, `MAP`, `SLA`, `ANALYTICS`, `EMPLOYEES`) without duplicating panels.
  - `DepartmentDashboard.jsx` renders department SLA KPIs, filters, `List`/`Map` toggle, and `Assigned to You` badges.
  - `ReportDetails.jsx` integrates SLA summary, role-appropriate workflow controls (Admin inline triage/assignment vs. Employee `Department Field-Work Actions`), `ReportTimelineSection.jsx`, `ReportDiscussionSection.jsx`, and `ReportEvidenceSection.jsx`.
  - Pure client utilities (`mapConfig.js`, `reportWorkflow.js`, `slaMeta.js`) keep styling, workflow transition mirrors, and XSS escaping cleanly decoupled.

---

## 3. Backend Architecture & API Organization (`server/src/`)

Each complex feature follows clean layered boundaries:
`*.routes.js` → shared middleware (`authenticate`, RBAC, rate limiters, upload, `validate(zodSchema)`) → `*.controller.js` → `*.service.js` (+ pure domain helpers) → `*.repository.js` / `*.model.js` → centralized `errorHandler`.

*(Lightweight domains—`departments`, `notifications`, `discussions`, and `employee-applications`—call Mongoose models directly inside services instead of thin wrapper repositories.)*

### Mounted API Modules (`server/src/app.js` under `/api/v1/*`, `/api/*`, `/v1/*`)
| Mount Prefix | Module | Primary Purpose |
| :--- | :--- | :--- |
| `/health`, `/api/health` | Root app | Uptime & liveness probe |
| `/api/v1/auth` | `auth` | Citizen-only registration (`registerLimiter`), unified login (`loginLimiter`), `/me` session check |
| `/api/v1/users` | `users` | Self-profile read/update, Cloudinary avatar upload/delete, password rotation (`tokenVersion++`) |
| `/api/v1/departments` | `departments` | Safe `/public` directory, authenticated `/`, Admin `/:id/employees` lookup, Admin department creation (`POST /`) |
| `/api/v1/department-employee-applications` | `employee-applications` | Public employee application + 1–5 private docs (`POST /`), applicant `/me` view/edit/resubmit & own doc Blob stream |
| `/api/v1/admin` | `employee-applications` | Admin application listing/detail/doc streaming, atomic `approve`/`reject`, employee directory & `isActive` toggle |
| `/api/v1/reports` | `reports` + `discussions` | Report creation (`CITIZEN`/`ADMIN`), scoped lists, `/map` geo query, status updates (`requireStaff`), assignment (`requireAdmin`), `/timeline`, `/comments`, `/evidence` |
| `/api/v1/sla` | `sla` | Admin config, global stats/history, manual escalation, batch recalculation/backfill, escalation ack, Employee `/department-stats`, operational `/reports/:id` |
| `/api/v1/analytics` | `analytics` | Admin `/summary`, filtered `/overview` (`$facet`), `/export/csv`, and `/export/pdf` (`pdfkit`) |
| `/api/v1/notifications` | `notifications` | Paginated user notification inbox and owner-checked mark-as-read (`PATCH /:id/read`) |

---

## 4. Database Design (10 Mongoose Collections)

| Collection / Model | Key Fields & Relationships | Indexes & Integrity Rules |
| :--- | :--- | :--- |
| **`User`** ([user.model.js](file:///D:/theLastbug/server/src/modules/users/user.model.js)) | `name`, `email`, `password` (bcrypt), `role` (`CITIZEN`/`ADMIN`/`DEPARTMENT_EMPLOYEE`), `department -> Department`, `employeeId`, `designation`, `employeeStatus` (`NONE`/`PENDING`/`APPROVED`/`REJECTED`/`SUSPENDED`), `isActive`, `phone`, `avatarUrl`, `avatarPublicId`, `preferences.inAppNotifications`, `tokenVersion` | Unique `email`; `pre('validate')` forces `department = null` for `CITIZEN`/`ADMIN` & requires `department` for `APPROVED` employees; `toJSON` strips `password`, `tokenVersion`, `avatarPublicId` |
| **`DepartmentEmployeeApplication`** ([employee-application.model.js](file:///D:/theLastbug/server/src/modules/employee-applications/employee-application.model.js)) | `applicant -> User` (unique), `fullName`, `email`, `phone`, `employeeId`, `designation`, `requestedDepartment -> Department`, `documents[]` (`documentType`, `originalFilename`, `mimeType`, `fileSizeBytes`, `storageKey`), `status` (`PENDING`/`APPROVED`/`REJECTED`), `adminRemarks`, `rejectionReason`, `reviewedBy -> User`, `reviewedAt`, `submittedAt`, `resubmittedAt`, `revisionNumber`, `history[]` | Index `{ status: 1, submittedAt: -1 }`; `toJSON` strips `documents[].storageKey`; stores zero password hashes |
| **`Department`** ([department.model.js](file:///D:/theLastbug/server/src/modules/departments/department.model.js)) | `name`, `code`, `description`, `contactEmail` (`PWD`, `SWM`, `ELEC`, `WSS` seeded by default) | Unique `name` & uppercase `code` |
| **`IssueReport`** ([report.model.js](file:///D:/theLastbug/server/src/modules/reports/report.model.js)) | `title`, `description`, `category`, `priority` (`LOW`..`CRITICAL`), `status`, `citizen -> User`, `assignedDepartment -> Department`, `assignedEmployee -> User`, `assignedWorker` (`String`), `rejectionReason`, `resolutionNotes`, `photoUrl`, `photoPublicId`, embedded `location`, embedded `sla` + `sla.history[]` | `{ createdAt: -1, status: 1 }`, `{ assignedDepartment: 1, status: 1 }`, `sla.deadlineAt`, `sla.status`, `sla.escalationLevel`, `assignedEmployee` |
| **`ReportComment`** ([comment.model.js](file:///D:/theLastbug/server/src/modules/discussions/comment.model.js)) | `report -> IssueReport`, `author -> User`, `authorRole` (`CITIZEN` \| `ADMIN` \| `DEPARTMENT_EMPLOYEE`), `body`, `visibility` (`PUBLIC` \| `INTERNAL`), `isEdited`, `editedAt` | `{ report: 1, visibility: 1, createdAt: 1 }` |
| **`ResolutionEvidence`** ([evidence.model.js](file:///D:/theLastbug/server/src/modules/discussions/evidence.model.js)) | `report -> IssueReport`, `uploadedBy -> User`, `url`, `publicId`, `caption`, `evidenceType` (`BEFORE`/`AFTER`/`COMPLETION`/`OTHER`), `visibility` (`PUBLIC`/`INTERNAL`), `mimeType`, `fileSizeBytes`, `originalFilename` | `{ report: 1, visibility: 1, createdAt: 1 }`; `toJSON` strips `publicId` |
| **`ActivityLog`** ([activity-log.model.js](file:///D:/theLastbug/server/src/modules/sla/activity-log.model.js)) | `report -> IssueReport` (nullable), `eventType`, `actor -> User`, `actorType` (`SYSTEM`/`ADMIN`/`CITIZEN`/`DEPARTMENT_EMPLOYEE`), `previousValue`, `newValue`, `escalationLevel`, `note`, `description`, `visibility`, `dedupeKey` | `{ createdAt: -1 }`, `{ report: 1, createdAt: 1, visibility: 1 }`, partial unique `{ report: 1, dedupeKey: 1 }` |
| **`Notification`** ([notification.model.js](file:///D:/theLastbug/server/src/modules/notifications/notification.model.js)) | `recipient -> User`, `report -> IssueReport` (optional), `application -> DepartmentEmployeeApplication` (optional), `event` (15 `NotificationEvents`), `title`, `message`, `isRead` | Indexed `recipient` |
| **`SlaConfig`** ([sla-config.model.js](file:///D:/theLastbug/server/src/modules/sla/sla-config.model.js)) | Singleton `key: 'DEFAULT'`, `categoryTargets`, `priorityMultipliers`, `atRiskThresholdPercent`, `escalationPolicy[]`, `schedulerIntervalMinutes`, `updatedBy -> User` | Unique `key` |
| **`SchedulerLock`** ([scheduler-lock.model.js](file:///D:/theLastbug/server/src/modules/sla/scheduler-lock.model.js)) | String `_id` (`'sla-escalation-runner'`, `'sla-recalculation-runner'`), `lockedBy`, `lockedUntil` | Atomic TTL lock lease |

---

## 5. Authentication, Authorization & Role-Based Access Control

- **JWT Verification (`auth.middleware.js`):** Every protected request verifies an HS256-pinned JWT (`JWT_SECRET >= 32` chars enforced in production in `env.js`) and queries the live `User` document for `_id`, `email`, `role`, `department`, `employeeStatus`, `isActive`, and `tokenVersion`. Password rotation increments `tokenVersion`, instantly invalidating old tokens (`401`). Suspended/inactive accounts (`isActive === false`) are rejected at login (`403`) and on active API requests (`401`).
- **Composable RBAC Middleware:**
  - `requireAdmin`: Allows `ADMIN` only.
  - `requireEmployee`: Allows `DEPARTMENT_EMPLOYEE` only if `employeeStatus === 'APPROVED'`, `isActive !== false`, and `department` is assigned.
  - `requireStaff`: Allows `ADMIN` or approved active `DEPARTMENT_EMPLOYEE`.
  - `requireOperationalUser`: Allows `ADMIN`, `CITIZEN`, or approved active `DEPARTMENT_EMPLOYEE`; explicitly blocks `PENDING`/`REJECTED`/`SUSPENDED` applicants (`403 Forbidden`) on operational report, map, discussion, and SLA endpoints.
  - `requireRole('CITIZEN', 'ADMIN')`: Protects `POST /api/v1/reports` so employee applicants and active field employees cannot file citizen reports through operational staff accounts.

---

## 6. Core Workflows & Architectural Subsystems

### A. Five Core Domain Invariants (Updated for 3 Roles)
1. **Scoped Ownership & Isolation:** Citizens access only their own `IssueReport` records; approved Department Employees access only complaints assigned to `req.user.department` (`403` across departments); Admins access all complaints (with citizen emails omitted). Pending/rejected employee applicants cannot access complaint workflows (`403`).
2. **Role-Scoped Management Permissions:** Full triage (`UNDER_REVIEW`, `VERIFIED`, `REJECTED`), department/employee assignment, evidence deletion, SLA policy changes, and staff verification require `ADMIN`. Approved Department Employees can progress `ASSIGNED -> IN_PROGRESS -> RESOLVED`, post comments/notes, and upload evidence exclusively within their department.
3. **Deterministic Workflow (`report.workflow.js`):** Illegal state jumps throw `ValidationError` (`400`); unauthorized employee transitions (e.g., trying `VERIFIED` or `REJECTED`) throw `ForbiddenError` (`403`); `REJECTED` requires `rejectionReason >= 5` chars.
4. **Assignment Referential Integrity:** `assignDepartment` verifies `departmentId` exists (`404`) and verifies any optional `assignedEmployeeId` belongs to that exact department as an active `APPROVED` `DEPARTMENT_EMPLOYEE` (`400`/`404`). Preserves legacy `assignedWorker` string normalization (`z.preprocess`).
5. **Event-Driven Notifications:** `NotificationService` creates preference-checked (`preferences.inAppNotifications`) in-app alerts for Citizens (`notifyCitizen`), Admins (`notifyAdmins`), specific users/applicants (`notifyUser`), and targeted/department-wide employees (`notifyDepartmentEmployees`).

### B. Complaint Lifecycle State Machine (`report.workflow.js`)

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED: Citizen submits complaint
    SUBMITTED --> UNDER_REVIEW: ADMIN begins review
    UNDER_REVIEW --> VERIFIED: ADMIN verifies defect
    UNDER_REVIEW --> REJECTED: ADMIN rejects (rejectionReason >= 5 chars)
    VERIFIED --> ASSIGNED: ADMIN assigns Department (& optional Employee)
    ASSIGNED --> IN_PROGRESS: ADMIN or same-dept APPROVED Employee starts work
    IN_PROGRESS --> RESOLVED: ADMIN or same-dept APPROVED Employee resolves
    REJECTED --> [*]
    RESOLVED --> [*]
```

### C. Department Employee Verification & Scoped Access Architecture

```mermaid
flowchart LR
    Register["POST /department-employee-applications (+ 1-5 Private Docs)"] --> Pending["User: PENDING | department: null (403 on operational routes)"]
    Pending -->|"Admin Inspects Blob Docs & Rejects"| Rejected["User: REJECTED + rejectionReason"]
    Rejected -->|"PATCH /me & POST /me/resubmit (revisionNumber++, history[])"| Pending
    Pending -->|"Admin Atomic Approve + User Update"| Approved["User: APPROVED + assigned Department"]
    Approved --> Workspace["/department Workspace (Dept-scoped Reports, Map, SLA Stats)"]
    Approved -->|"Admin Suspend (isActive: false)"| Suspended["Blocked: 403 Login / 401 Active JWT"]
```

- **Private Document Handling (`document-storage.js`):** Writes random hex storage keys inside `server/uploads/employee-docs` (`path.resolve` traversal guard), strips `storageKey` in `toJSON()`, and serves downloads/previews only to the owning applicant or an `ADMIN` with `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.
- **Atomic Consistency:** Approval uses conditional `findOneAndUpdate({ _id, status: 'PENDING' })` + compensating `application` rollback if updating the `User` fails (compatible with standalone MongoDB / `mongodb-memory-server`).

### D. Main User-Role Interactions

```mermaid
flowchart LR
    Citizen["CITIZEN"] -->|"Create Report + Track Own List/Map + PUBLIC Comments"| Reports["IssueReport & Discussions"]
    Applicant["PENDING / REJECTED Applicant"] -->|"View Status, Docs & Resubmit (/employee/application-status)"| App["DepartmentEmployeeApplication"]
    Applicant -.->|"Blocked 403"| Reports
    Employee["APPROVED DEPARTMENT_EMPLOYEE"] -->|"Dept-Scoped List/Map/Stats + IN_PROGRESS/RESOLVED + PUBLIC/INTERNAL Notes + Evidence"| Reports
    Admin["ADMIN"] -->|"Verify/Reject/Suspend Staff"| App
    Admin -->|"Triage, Assign Dept/Employee, SLA Config/Recalc, Analytics CSV/PDF, Delete Evidence"| Reports
```

### E. SLA, Interactive Map, Discussions, Evidence & Analytics
- **SLA & Escalation (`sla.calculator.js`, `sla.scheduler.js`, `sla.service.js`):** Computes `targetHours = max(1, round(categoryBaseHours * priorityMultiplier))` and `deadlineAt = createdAt + targetHours * 3,600,000`. Evaluates live `ON_TRACK`, `AT_RISK` (`<= 25%`), `BREACHED`, `RESOLVED`, or `UNASSIGNED` (`!deadlineAt`). Background `setTimeout` (`SlaConfig.schedulerIntervalMinutes`) + startup catch-up run escalation cycles (`Level 1: 0h`, `Level 2: 12h`, `Level 3: 24h`) protected by MongoDB `SchedulerLock` and `ActivityLog.dedupeKey`. `POST /api/v1/sla/recalculate` recomputes active complaints from `createdAt` and backfills legacy `deadlineAt: null` rows in `_id` keyset batches of `100`, preserving `sla.history[]`.
- **Interactive Complaint Map (`report.repository.js`, `ComplaintMap.jsx`):** `GET /api/v1/reports/map` enforces role/department filtering, bounds/category/status/date/search filters, lightweight marker projection (max `500`), truncation metadata, Leaflet clustering, XSS `escapeHtml` popups, and Admin spatial hotspots (`computeHotspots`).
- **Discussion, Evidence & Timeline (`discussion.service.js`):** Staff (`ADMIN` & same-dept active `DEPARTMENT_EMPLOYEE`) can post `PUBLIC` or `INTERNAL` notes (`ReportComment`) and upload Cloudinary `ResolutionEvidence` (`BEFORE`/`AFTER`/`COMPLETION`/`OTHER`; `ADMIN` only deletes). `CITIZEN` users never see `INTERNAL` comments, `INTERNAL` evidence, or `INTERNAL_ONLY_ACTIVITY_TYPES` events.
- **Analytics & Exports (`analytics.repository.js`, `analytics.service.js`, `AnalyticsCharts.jsx`):** Admin-only single-pass `$facet` aggregation pipeline computes KPIs, breakdowns, min/avg/max resolution hours, live SLA compliance rate, and zero-gap monthly trends. Supports PII-free CSV exports (`sanitizeCsvCell` neutralizing `=,+,-,@,\t,\r`, max `5,000` rows) and formatted A4 PDF exports (`pdfkit`).

---

## 7. Security & Privacy Summary

- **Auth & Sessions:** `bcryptjs` (10 rounds); HS256 JWTs verified against DB `tokenVersion` & `isActive` (`localStorage` storage chosen for decoupled Vercel/Render origins; `HttpOnly` refresh cookies remain a future enhancement).
- **Input & Query Safety:** Zod `.strict()` schemas block mass assignment and NoSQL operator injection (`?status[$ne]=REJECTED` -> `400`), plus `search` regex escaping.
- **Uploads & Concurrency:** Size limits (`15 MB` reports/evidence, `5 MB` avatars, `10 MB` employee docs), extension/MIME + binary magic-byte inspection (`JPEG`, `PNG`, `WebP`, `PDF`), `MAX_CONCURRENT_UPLOADS = 5` (`429`), direct `res.cloudinary.com` injection rejection, and orphan Cloudinary cleanup.
- **HTTP & Privacy:** Helmet CSP/HSTS (`x-powered-by` disabled), 6 tiered `express-rate-limit` limiters, Leaflet `escapeHtml`, CSV formula escaping, and citizen email omission (`populate('citizen', 'name')`) across Admin/Employee report, SLA, and analytics payloads.

---

## 8. Architectural Design Principles & Trade-offs (IT643 Summary)

1. **Pure Domain Isolation (SRP/DIP):** `report.workflow.js` and `sla.calculator.js` import zero Express or Mongoose code, enabling millisecond unit tests.
2. **Repository Boundary (Information Hiding):** `ReportRepository` and `AnalyticsRepository` centralize query projections (eliminating citizen email leaks cleanly in one layer) and accept mocks in unit tests.
3. **Standalone MongoDB Compatibility Trade-off:** Because `mongodb-memory-server` runs standalone without replica sets, `EmployeeApplicationService.approveApplication` pairs atomic conditional `findOneAndUpdate({ _id, status: 'PENDING' })` with manual compensating rollback rather than multi-document ACID transactions.
4. **Monolith Over Microservices:** Avoided Kafka/microservice containers so evaluators can run the entire stack and automated test suites locally with zero external infrastructure dependencies.
