# TESTING.md — FixMyStreet Software Testing & Verification

> **Project:** FixMyStreet — Civic Issue Reporting and Municipal Management Platform  
> **Course:** IT643 — Software Design and Testing | **Institution:** DAU  
> **Repository State:** Branch `main`, commit `086d6e9`  
> **Latest Execution Date:** December 8, 2026

---

## 1. Testing Objectives & Strategy

FixMyStreet uses a three-tier automated testing strategy running completely offline against isolated in-memory databases and mocked external storage/HTTP layers:

1. **Testing Objectives:**
   - Verify core domain invariants (citizen ownership, department isolation, role-scoped status transitions, referential integrity, and event notifications).
   - Verify three-role authentication and authorization (`CITIZEN`, `DEPARTMENT_EMPLOYEE`, `ADMIN`), including strict isolation of `PENDING`/`REJECTED`/`SUSPENDED` employee applicants (`403` / `401`).
   - Verify private verification document handling, image upload magic bytes, rate limiters, concurrency semaphores, NoSQL/XSS/CSV-formula protections, SLA calculation/escalation/recalculation, geospatial map filtering, discussions/evidence visibility, analytics pipelines, and citizen email minimization.
   - Confirm clean production frontend bundling via `vite build`.

| Layer | Tools & Frameworks | Scope & Isolation Mechanism |
| :--- | :--- | :--- |
| **Backend Unit Testing** | Jest (`^29.7.0`) | Pure state machine (`report.workflow.js`), pure SLA math (`sla.calculator.js`), auth middleware guards, production `seed.js` guard, and isolated services (`AuthService`, `ReportService`, `UserService`) with mocked repositories & Cloudinary |
| **Backend API & Integration Testing** | Jest + Supertest (`^7.0.0`) + `mongodb-memory-server` (`^10.1.3`) | Boots Express `app.js` against ephemeral in-memory MongoDB instances across **15** API integration/security suites (`server/tests/`), verifying real HTTP routing, Zod schemas, uploads, and DB state |
| **Frontend Component Testing** | Vitest (`^2.1.8`) + `@testing-library/react` (`^16.1.0`) + `@testing-library/user-event` + `jsdom` (`^25.0.1`) | Renders real React pages and UI components inside `<MemoryRouter>` across **9** component suites (`client/src/test/`), mocking `services/api.js` and Leaflet where needed |
| **Production Build Verification** | Vite (`^5.4.11`) (`vite build`) | Verifies ES module graph, JSX compilation, Tailwind CSS output, and production bundle integrity |

---

## 2. Verified Test Execution Results (December 8, 2026)

All commands were executed sequentially against the latest implementation (`086d6e9`):

### A. Backend Test Suite (`npm run test:server`)
- **Command:** `cross-env NODE_ENV=test jest --runInBand --detectOpenHandles --forceExit`
- **Duration:** `94.2 s`
- **Result:** **21 passed, 21 total suites** | **139 passed, 139 total tests** | **0 failed, 0 skipped**

### B. Frontend Test Suite (`npm run test:client`)
- **Command:** `vitest run`
- **Duration:** `32.60 s`
- **Result:** **9 passed, 9 total files** | **42 passed, 42 total tests** | **0 failed, 0 skipped**

### C. Production Build (`npm run build`)
- **Command:** `vite build` (`client` workspace)
- **Duration:** `8.64 s`
- **Result:** **Succeeded** — `1,684` modules transformed (`dist/index.html` `0.54 kB`, `dist/assets/index-gc4Dtysg.css` `52.68 kB`, `dist/assets/index-6KhlNrPy.js` `692.58 kB`, accompanied by Vite's `> 500 kB` chunk-splitting advisory).

---

## 3. Automated Coverage Breakdown by Feature & Test Category

### Backend Unit Tests (`6` Suites, `40` Tests)
| Test File (`server/src/`) | Tests Passed | Domain Covered |
| :--- | :---: | :--- |
| `modules/reports/report.workflow.test.js` | 10 | Pure workflow transition rules (`SUBMITTED -> ... -> RESOLVED`, `REJECTED`, invalid jump errors) |
| `modules/reports/report.service.test.js` | 13 | Rules 1–5 with mocked collaborators + Cloudinary upload/502 error/DB failure cleanup & payload stripping |
| `shared/middleware/auth.middleware.test.js` | 7 | JWT bearer validation, missing/malformed headers, deleted user rejection, `requireAdmin`/`requireCitizen` |
| `modules/auth/auth.service.test.js` | 6 | Citizen signup, duplicate email conflict, bcrypt password verification, invalid credential errors |
| `config/seed.test.js` | 3 | Production environment refusal guard (including `ALLOW_PRODUCTION_SEED=true`) and dev seeding |
| `modules/users/user.service.test.js` | 1 | Avatar Cloudinary cleanup on database write failure |

### Backend API, Security & Integration Tests (`15` Suites, `99` Tests)
| Test File (`server/tests/`) | Category | Tests Passed | Areas Covered |
| :--- | :--- | :---: | :--- |
| `auth.api.test.js` | Auth & Health | 7 | `/health`, registration (`201` / `409`), login (`200` / `401`), `/auth/me` |
| `user_profile.api.test.js` | Account & Auth | 14 | Profile fetch/edit, role/email lock, avatar upload/replace/delete/502 handling, password change & `tokenVersion` revocation |
| `security.api.test.js` | Security & RBAC | 11 | Signup role escalation block, deleted/inactive token rejection, HS256 enforcement, `?status[$ne]=REJECTED` NoSQL block, pagination cap, `CastError` -> `400`, Helmet CSP/headers |
| `rate_limit.api.test.js` | Security | 4 | Login brute-force throttling (`429`), `skipSuccessfulRequests`, uniform anti-enumeration errors |
| `department_employee.api.test.js` | Employee Verification | 3 | End-to-end flows: employee application & validation, `PENDING`/`REJECTED` `403` isolation, Admin doc Blob streaming, rejection & resubmission `history[]`, atomic approval, department-wide access, cross-dept `403` isolation, employee transitions (`ASSIGNED -> IN_PROGRESS -> RESOLVED`), staff notes, evidence, dept SLA stats & notifications |
| `business_rules.api.test.js` | Complaint Lifecycle | 5 | Business Rules 1–5 verification via HTTP |
| `report_management.api.test.js` | Lifecycle & Assignment | 4 | Optional worker `""` normalization, unchanged-dept duplicate-alert prevention, RBAC/validation, inline status steps |
| `report_upload.api.test.js` | Uploads | 10 | JPEG/PNG/WebP magic bytes, 15 MB & spoofed file rejection (`400`), Cloudinary 502 handling, DB fail cleanup, URL injection block |
| `upload_concurrency.api.test.js` | Concurrency | 6 | 5-upload concurrency semaphore (`429` on 6th request) and slot release on finish/error/close |
| `report_map.api.test.js` | Interactive Map | 8 | Map `401` auth, role scoping, valid/missing/out-of-range coords, bbox/date/search filters, NoSQL check, truncation meta |
| `discussion_timeline.api.test.js` | Discussion & Evidence | 7 | Public comments, IDOR block (`403`), `INTERNAL` mass-assignment block, admin replies, edit/delete permissions, chronological timeline deduplication, evidence upload/magic bytes/cleanup |
| `sla_escalation.api.test.js` | SLA & Escalation | 8 | Pure calculator (`ON_TRACK`/`AT_RISK`/`BREACHED`/`RESOLVED`), client override strip, deadline preservation, step-by-step scheduler + `SchedulerLock`, citizen sanitization, config/acknowledge APIs |
| `sla_recalculation.api.test.js` | SLA Recalculation | 3 | `createdAt`-based recalculation, legacy `deadlineAt: null` backfill, closed report exclusion, `sla.history[]`, idempotency, partial batch error isolation |
| `analytics_reporting.api.test.js` | Analytics & Exports | 7 | Admin RBAC (`401`/`403`), query validation, empty DB safety, `$facet` KPIs/zero-gap trends/SLA metrics, filters, formula-safe CSV + PII omission, PDFKit binary export |
| `citizen_privacy.api.test.js` | Citizen Privacy | 2 | Citizen email omission across all Admin report/SLA/detail APIs while keeping names & self-profile emails |

### Frontend Component Tests (`9` Files, `42` Tests)
| Test File (`client/src/test/`) | Tests Passed | UI Behavior Verified |
| :--- | :---: | :--- |
| `Login.test.jsx` | 3 | Login form fields, validation, invalid credential alert |
| `Navbar.test.jsx` | 4 | Role-aware visitor, citizen, and admin navbar rendering |
| `Profile.test.jsx` | 6 | Profile display, edits, avatar upload/remove modal, password rotation & error handling |
| `ComplaintMap.test.jsx` | 6 | Valid pins vs missing coords, XSS popup escaping, error/loading/empty states, Citizen & Admin hotspot toggles |
| `ReportAdminControls.test.jsx` | 5 | Hidden admin controls for citizens, inline dept assignment w/o worker string, error display, valid status transitions, Assign modal |
| `DepartmentEmployee.test.jsx` | 4 | `DepartmentEmployeeRegister` attachments, `EmployeeApplicationStatus` rejection & resubmission, `AdminEmployeeVerification` doc preview & approval, `DepartmentDashboard` + `Navbar` + `ReportDetails` field-work controls |
| `DiscussionTimeline.test.jsx` | 3 | Public citizen comments without internal toggles, staff `INTERNAL` note styling/posting & evidence upload, error retry |
| `SlaManagement.test.jsx` | 6 | `CreateReport` priority selector, Admin SLA health cards/filters, escalation check/acknowledge/config save, `Recalculate Existing SLAs` modal/counts/errors, `SLA Not Assigned` badge |
| `AnalyticsDashboard.test.jsx` | 5 | KPI cards/SVG charts/trends, filter/reset/empty states, error retry, concurrent CSV/PDF click guard, Admin tab vs Citizen exclusion |

---

## 4. Business-Rule Verification Table & Evaluation Summary (IT643)

| Rule | Verification Locations | Status |
| :--- | :--- | :--- |
| **Rule 1 — Scoped Access (Citizen Own / Dept Employee Own Dept / Admin All; Pending Applicants Blocked):** | `business_rules.api.test.js`, `department_employee.api.test.js`, `report.service.test.js` | **Verified** |
| **Rule 2 — Role-Scoped Triage & Field Permissions:** | `business_rules.api.test.js`, `department_employee.api.test.js`, `report_management.api.test.js` | **Verified** |
| **Rule 3 — Deterministic Role-Scoped Lifecycle Transitions:** | `report.workflow.test.js`, `business_rules.api.test.js`, `department_employee.api.test.js` | **Verified** |
| **Rule 4 — Department & Employee Assignment Referential Integrity:** | `business_rules.api.test.js`, `report_management.api.test.js`, `department_employee.api.test.js` | **Verified** |
| **Rule 5 — Event-Driven Preference-Aware Notifications:** | `business_rules.api.test.js`, `discussion_timeline.api.test.js`, `department_employee.api.test.js` | **Verified** |

* **Example Weak Assertion Identified:** `GET /health returns 200 with status ok` (`server/tests/auth.api.test.js`) only verifies HTTP process liveness and uptime, not live MongoDB Atlas, Cloudinary, or disk storage health.

---

## 5. Automated Offline Tests vs. Manual Live-Environment Scope

| Area | Automated Offline Coverage | Manual / Unverified Live Scope |
| :--- | :--- | :--- |
| **HTTP APIs, Auth, RBAC & DB Queries** | Real Express HTTP + `mongodb-memory-server` | Live Render/Vercel cross-origin production headers & TLS routing |
| **Cloudinary Media Uploads** | Mocked `cloudinary.uploader` (`502` & orphan cleanup tested) | Real Cloudinary credential round-trip & CDN delivery |
| **Employee Verification Disk Storage** | Private local file writes, `storageKey` redaction, & Blob download tested | Browser PDF/image rendering in real tabs & persistent disk survival on cloud hosts |
| **Map & Scheduler Runtime** | API geo queries & mocked Leaflet DOM tested; `runEscalationCycle()` invoked directly | Live OpenStreetMap tile fetching & multi-minute real `setTimeout` ticks |
| **E2E Browser, Coverage % & Audits** | *Not automated* | No `--coverage` percentages measured, no Playwright E2E suite, and no external penetration test performed |

---

## 6. Known Limitations & Untested Areas

1. **No Measured Code Coverage Percentages:** Neither Jest `--coverage` nor Vitest coverage reporting is configured or measured.
2. **No Isolated Unit Suite for Employee Verification Service / New Middleware:** `employee-application.service.js`, `requireEmployee`, `requireStaff`, and `requireOperationalUser` are tested thoroughly through API integration and frontend component tests rather than standalone mocked unit suites (`auth.middleware.test.js` tests core JWT/`requireAdmin`/`requireCitizen`).
3. **CPU-Contention Timing Sensitivity:** Running `npm run test:server` and `npm run test:client` simultaneously on the same workstation can trigger occasional `waitFor` timeouts; executing both suites sequentially yields reliable passes.
4. **No Live Cloud Persistence or Deployment Automation Tests:** Ephemeral container disk survival for `server/uploads/employee-docs` and live Atlas/Cloudinary/Vercel/Render integration require manual verification in the target hosting environment.
