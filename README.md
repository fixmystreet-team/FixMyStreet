# FixMyStreet

**FixMyStreet** is a full-stack MERN (MongoDB, Express.js, React, Node.js) **Civic Issue Reporting and Municipal Management Platform**. It provides citizens with a transparent portal to report local public-infrastructure defects with location and photographic proof, while equipping verified municipal department employees and administrators with structured workflows, SLA governance, geospatial analytics, and privacy-hardened collaboration tools.

---

## Problem Addressed & Objectives

Traditional civic grievance channels (phone helplines, spreadsheets, ad-hoc emails) suffer from fragmented intake, unverified field access, missing turnaround deadlines, poor spatial awareness, and accidental leakage of citizen contact details.

**Main Objectives:**
1. Standardize citizen complaint submission with categories, priorities, addresses, optional GPS coordinates, and validated photographic evidence.
2. Enforce role-based governance across three authenticated personas: **Citizens (`CITIZEN`)**, verified **Department Employees (`DEPARTMENT_EMPLOYEE`)**, and **Administrators (`ADMIN`)**.
3. Gate staff onboarding through private verification document uploads, Admin inspection, rejection/resubmission tracking, and department-scoped operational access.
4. Automate SLA deadline calculation, multi-tier breach escalations, and audit-safe retroactive SLA recalculation / legacy backfill.
5. Provide interactive clustered complaint maps, isolated public vs. internal staff discussions, resolution evidence galleries, in-app notifications, and PII-free CSV/PDF analytics exports.

---

## Key Features & Three User Roles

| Role | Access & Workspace | Core Implemented Capabilities |
| :--- | :--- | :--- |
| **`CITIZEN`** | `/dashboard`, `/reports/new`, `/reports/:id`, `/profile`, `/notifications` | Register via public signup; submit complaints (`POTHOLE`, `GARBAGE`, `STREETLIGHT`, `WATER_LEAKAGE`, `INFRASTRUCTURE_OTHER`) with priority, coordinates, and optional image (`<= 15 MB`); track own complaints in List or Map view; view `PUBLIC` timeline/comments/evidence & safe SLA deadline info; manage own `PUBLIC` comments, profile, Cloudinary avatar, password, and notification preferences. |
| **`DEPARTMENT_EMPLOYEE`** | `/employee/register`, `/employee/application-status`, `/department`, `/reports/:id`, `/profile`, `/notifications` | Self-register with staff details and 1–5 verification documents (`PDF`, `JPEG`, `PNG`, `WebP`, `<= 10 MB` each); view application status & Admin feedback; edit/resubmit rejected applications; once **Approved & Active**, view only complaints assigned to their department (`List` + `Map` + `GET /api/v1/sla/department-stats`), transition assigned complaints (`ASSIGNED -> IN_PROGRESS -> RESOLVED`), post `PUBLIC` or `INTERNAL` notes, and upload resolution evidence. |
| **`ADMIN`** | `/admin` (`TABLE`, `MAP`, `SLA`, `ANALYTICS`, `EMPLOYEES`), `/reports/:id`, `/profile`, `/notifications` | Triage all complaints through the full lifecycle (`SUBMITTED -> UNDER_REVIEW -> VERIFIED / REJECTED -> ASSIGNED -> IN_PROGRESS -> RESOLVED`); create departments (`POST /api/v1/departments`) and assign complaints to departments & specific approved employees; verify/reject employee applications via private document inspection and activate/suspend verified staff; configure SLA rules, acknowledge/run escalations, and trigger batch SLA recalculation; view spatial hotspots; post `PUBLIC`/`INTERNAL` notes, upload/delete evidence; inspect `$facet` analytics and export sanitized CSV/PDF reports. Citizen emails are omitted from Admin/Employee complaint & export views. |

---

## Department Employee Registration & Verification Workflow

1. **Self-Registration (`/employee/register` -> `POST /api/v1/department-employee-applications`):** Applicants select a department from the safe public directory (`GET /api/v1/departments/public`), enter employee ID, designation, contact details, and upload 1–5 supporting documents (`EMPLOYEE_ID_CARD`, `APPOINTMENT_LETTER`, `AUTHORIZATION_LETTER`, or `OTHER`). Uploaded documents are magic-byte validated and saved privately outside public static directories (`server/uploads/employee-docs`).
2. **Pending Isolation (`PENDING`):** Newly created accounts receive `role: 'DEPARTMENT_EMPLOYEE'`, `employeeStatus: 'PENDING'`, and `department: null`. Signing in routes them strictly to `/employee/application-status`. Backend middleware (`requireOperationalUser`) blocks (`403 Forbidden`) pending, rejected, and suspended applicants from accessing Citizen complaint submission, report lists, maps, discussions, or SLA routes.
3. **Admin Review (`/admin` -> Employee Verification):** Administrators inspect submitted metadata and preview/download supporting documents via authenticated Blob endpoints (`X-Content-Type-Options: nosniff`, `Cache-Control: no-store`).
4. **Approval or Rejection:**
   - **Approve (`PATCH .../approve`):** Atomically transitions the application to `APPROVED`, updates the user (`employeeStatus: 'APPROVED'`, `department`, `isActive: true`), logs an `ActivityLog` event, notifies the employee, and unlocks `/department`.
   - **Reject (`PATCH .../reject`):** Records mandatory rejection feedback, keeps `department: null`, and notifies the applicant.
5. **Resubmission (`PATCH /me` & `POST /me/resubmit`):** Rejected applicants inspect Admin feedback on `/employee/application-status`, update details or add/replace/delete documents, and resubmit back to `PENDING`—incrementing `revisionNumber` and archiving snapshots in `history[]`.
6. **Staff Access Control (`PATCH /api/v1/admin/department-employees/:userId/status`):** Admins can suspend (`isActive: false`) or reactivate verified employees; suspended users are blocked on login (`403`) and active JWT requests (`401`).

---

## Technology Stack

- **Frontend (`client/`):** React `^18.3.1`, Vite `^5.4.11`, Tailwind CSS `^3.4.17`, React Router DOM `^6.28.1`, Axios `^1.7.9`, Leaflet `^1.9.4` + `leaflet.markercluster` `^2.0.0`, Lucide React `^0.473.0`, custom SVG charts (`AnalyticsCharts.jsx`)
- **Backend (`server/`):** Node.js (v18+), Express `^4.21.2`, Mongoose `^8.9.5`, Zod `^3.24.1`, `bcryptjs` `^2.4.3`, `jsonwebtoken` `^9.0.2`, `helmet` `^8.3.0`, `cors` `^2.8.5`, `express-rate-limit` `^8.7.5`, `multer` `^1.4.5-lts.1`, `cloudinary` `^2.11.0`, `pdfkit` `^0.15.2`
- **Database & Storage:** MongoDB / MongoDB Atlas (10 collections), Cloudinary (`fixmystreet/reports`, `fixmystreet/avatars`), Private Local Disk (`server/uploads/employee-docs`)
- **Testing & Dev Tooling:** Jest `^29.7.0`, Supertest `^7.0.0`, `mongodb-memory-server` `^10.1.3`, Vitest `^2.1.8`, `@testing-library/react` `^16.1.0`, `@testing-library/user-event` `^14.5.2`, `jsdom` `^25.0.1`, `concurrently` `^9.1.2`, `nodemon` `^3.1.9`

---

## System Architecture & Project Structure

FixMyStreet uses a **client–server modular monolith** organized into root npm workspaces (`client` and `server`):

```text
FixMyStreet/
├── client/                          # React + Vite SPA
│   ├── .env.example                 # VITE_API_BASE_URL template
│   └── src/
│       ├── components/              # admin/, analytics/, common/, employees/, layout/, map/, reports/, sla/
│       ├── context/                 # AuthContext.jsx (JWT, role & applicant helpers)
│       ├── pages/                   # Home, Login, Register, Citizen/Admin/Department dashboards, Employee Register/Status, Profile, ReportDetails, Notifications
│       ├── services/api.js          # Axios instance + Bearer & 401 interceptors + Blob downloads
│       ├── utils/                   # mapConfig.js, reportWorkflow.js, slaMeta.js
│       └── test/                    # 9 Vitest component test files
├── server/                          # Express REST API + Background SLA Worker
│   ├── .env.example                 # Backend environment variable template
│   ├── src/
│   │   ├── app.js                   # Helmet CSP, CORS, rate limiters, /api/v1 + /api + /v1 mounts
│   │   ├── server.js                # DB connect, dept seeding, SLA scheduler startup, graceful shutdown
│   │   ├── config/                  # env.js, db.js (DNS SRV config), cloudinary.js, seed.js, seed.test.js
│   │   ├── modules/                 # auth, users, departments, employee-applications, reports, discussions, notifications, sla, analytics
│   │   └── shared/                  # app-error.js & auth/error/rate-limit/upload/validate middleware
│   └── tests/                       # 15 Supertest + mongodb-memory-server integration suites
├── DESIGN.md                        # System architecture, DB models, security & Mermaid diagrams
├── TESTING.md                       # Verified test strategy, suites, results & limitations
├── UBIQUITOUS_LANGUAGE.md           # Domain terminology & semantic boundaries
└── package.json                     # Workspace scripts (dev, seed, test:server, test:client, build)
```

---

## Prerequisites

- **Node.js** `v18+` and **npm**
- **MongoDB** (a MongoDB Atlas cluster URI or local MongoDB service)
- **Cloudinary** account (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) if testing live image uploads outside offline automated tests

---

## Installation & Environment Configuration

### 1. Clone and Install Dependencies
```bash
git clone https://github.com/fixmystreet-team/FixMyStreet.git
cd FixMyStreet
npm install
```
*(Legacy remote alias `https://github.com/jaydip679/FixMyStreet.git` redirects to `fixmystreet-team/FixMyStreet.git`.)*

### 2. Configure Environment Variables

Copy the example templates and populate your own local values (never commit `.env` files):

**Backend (`server/.env` from [server/.env.example](file:///D:/theLastbug/server/.env.example)):**
| Variable | Purpose | Default / Example in Template |
| :--- | :--- | :--- |
| `NODE_ENV` | Runtime mode (`development`, `test`, `production`) | `development` |
| `PORT` | Express HTTP port | `5000` |
| `MONGODB_URI` | MongoDB / Atlas connection URI (`db.js` configures `8.8.8.8` & `1.1.1.1` DNS for SRV lookups) | Local `mongodb://localhost:27017/fixmystreet` fallback in `env.js` |
| `JWT_SECRET` | HS256 signing secret (**required `>= 32` chars in `production` without fallback**) | Template placeholder in `.env.example` |
| `JWT_EXPIRES_IN` | Optional JWT lifetime (supported in `env.js`) | `7d` |
| `CLIENT_URL` | Allowed CORS/CSP frontend origin(s) (comma-separated supported) | `http://localhost:5173` |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name for report/avatar/evidence uploads | Empty if unset |
| `CLOUDINARY_API_KEY` | Cloudinary API key | Empty if unset |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret | Empty if unset |

**Frontend (`client/.env` from [client/.env.example](file:///D:/theLastbug/client/.env.example)):**
| Variable | Purpose | Default / Example |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | Backend API base URL (Vite dev server also proxies `/api` to `http://localhost:5000`) | `http://localhost:5000/api` (falls back to `/api` in `api.js`) |

---

## Database Setup, Running, Testing & Building

### Optional Development Seeding
```bash
npm run seed
```
- **Production Safety Guard:** Refuses immediately (`throw Error`) whenever `NODE_ENV === 'production'`.
- **What It Seeds:** Creates demo Citizen, Admin, and approved `PWD`/`WSS` Department Employee accounts, sample `PENDING` and `REJECTED` employee applications, municipal departments (`PWD`, `SWM`, `ELEC`, `WSS`), sample complaints with SLA deadlines and legacy uninitialized examples, and logs the demo credentials to stdout in development.
- *(Note: On normal server startup via `server.js`, default departments `PWD`, `SWM`, `ELEC`, and `WSS` are automatically seeded if the `Department` collection is empty.)*

### Start Application Locally
```bash
# Start both backend (nodemon on :5000) and frontend (Vite on :5173)
npm run dev

# Or run individually:
npm run dev:server
npm run dev:client

# Production-style backend start:
npm run start --workspace=server
```

### Run Automated Tests (Recommended Sequentially)
All tests run offline using `mongodb-memory-server`, mocked Cloudinary/Axios adapters, and `jsdom` (zero external Atlas or Cloudinary credentials needed):
```bash
# Backend unit & API integration tests (Jest + Supertest)
npm run test:server

# Frontend component tests (Vitest + React Testing Library)
npm run test:client
```
*(Running `test:server` and `test:client` sequentially avoids CPU-contention timeouts in async UI assertions.)*

### Build Frontend for Production
```bash
npm run build
```
Generates optimized static assets in `client/dist/`.

---

## Deployment Notes (Verified Configuration Only)

- **Configured Origins & Health Endpoints (`server/src/app.js`):**
  - Reverse proxy support enabled (`app.set('trust proxy', 1)`).
  - Readiness endpoints exposed at `GET /health` and `GET /api/health`.
  - Helmet CSP `connectSrc` and CORS allow `CLIENT_URL` alongside configured production origins (`https://fix-my-street-kappa.vercel.app` for the frontend SPA and `https://fixmystreet-qa7b.onrender.com` for the Express API).
- **No Automated CI/CD or Live Host Verification in Repo:** No `vercel.json`, `render.yaml`, or `.github/workflows` files exist in this repository, and live remote deployments are **not** verified by the local offline test suites.
- **Persistent Disk Caveat for Verification Documents:** Department Employee verification uploads are written to local disk (`server/uploads/employee-docs`). Ephemeral container hosts reset local disk files on redeploy/restart unless backed by a persistent disk mount or migrated to private cloud object storage.

---

## Project Documentation Deliverables

- [DESIGN.md](file:///D:/theLastbug/DESIGN.md) — System & modular monolith architecture, 10 database models, security/privacy design, and Mermaid workflow/role diagrams.
- [TESTING.md](file:///D:/theLastbug/TESTING.md) — Test strategy, verified backend (`21/21` suites, `139/139` tests) and frontend (`9/9` files, `42/42` tests) execution results, and limitations.
- [UBIQUITOUS_LANGUAGE.md](file:///D:/theLastbug/UBIQUITOUS_LANGUAGE.md) — Canonical domain glossary and semantic distinctions synchronized with the codebase.
