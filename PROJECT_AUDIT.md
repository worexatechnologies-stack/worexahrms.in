# PROJECT AUDIT — Worexa PeopleOS (HRMS)

## 1. Executive Summary
Worexa PeopleOS is a production multi-tenant Human Resource Management System serving **Worexa** (`worexa`, database `hrms`) and managed client tenants such as **Viyana Production** (`viyana`, database `hrms_viyana`). It supports two primary user personas—**HR Administrators** (`role: "hr"`) and **Employees** (`role: "employee"`)—covering real-time attendance & break state-machine tracking, automatic tab-presence pausing, WFH requests & live status monitoring, leave workflows, monthly payroll & printable payslips, employee directories & structured profiles, IT helpdesk ticketing, OKRs/performance reviews, recruitment/ATS pipeline, HR letter studio, holiday calendar, and notification/voice alert delivery.

---

## 2. Existing Technology Stack

| Layer | Existing Implementation |
|---|---|
| **Frontend Framework** | React 19.2.4 (`react`, `react-dom`) with Vite 7.3.0 (`@vitejs/plugin-react`) |
| **Routing** | `react-router-dom` 7.10.1 (`BrowserRouter`, lazy-loaded `HrRoutes` / `EmpRoutes`) |
| **State Management** | Redux Toolkit 2.12.0 (`authSlice` + RTK Query `apiSlice`) |
| **HTTP Client** | Axios 1.15.1 (`src/services/api.js` with concurrency queue, 5s GET cache, busy-retry, 401 redirect) |
| **Styling & UI** | Tailwind CSS v4 (`@tailwindcss/vite` 4.3.1) + `src/styles.css` (10,646 lines, light & obsidian dark CSS variables), `lucide-react` 1.33.0 (`@mui/material` & `@mui/x-charts` are in `package.json` but unused in `src/`) |
| **Backend Runtime** | PHP 8.1+ REST-style scripts (`api/*.php`) with Apache `.htaccess` / PHP built-in server (`127.0.0.1:8096`) |
| **Database** | MongoDB Atlas (`mongodb/mongodb` Composer package, multi-database tenancy `hrms` + `hrms_viyana`) |
| **Authentication** | Custom HS256 JWT (`api/config/auth.php`) stored in `HttpOnly` cookie `hrms_token` (+ Bearer fallback), bcrypt `$2y$` password hashes, WebAuthn (`api/webauthn.php`) |
| **Background Jobs & Cron** | PHP CLI scripts (`scripts/attendance-cron.php` for auto-absent & 21:30 auto-close; `scripts/queue-worker.php` polling MongoDB `jobs` collection) |

---

## 3. Existing Directory Structure

```text
public_html/
├── api/
│   ├── config/
│   │   ├── bootstrap.php          # Env loading, strict CORS, error handler, input/respond/ok/fail helpers
│   │   ├── mongodb.php            # MongoClient singleton, APM timing, dynamic tenant DB switching
│   │   ├── mongodb-helpers.php    # CRUD wrappers, sanitizeFilter, createNotification, closeAllOpenSessions
│   │   ├── auth.php               # HS256 JWT create/decode, hrms_token cookie, current_user()
│   │   ├── rate-limit.php         # APCu / temp-file rate limiter
│   │   └── queue.php              # MongoDB-backed job queue
│   ├── services/
│   │   └── AttendanceService.php  # State machine & live timer duration calculations
│   ├── *.php                      # 19 endpoint files (login, logout, me, dashboard, employees, attendance, etc.)
│   ├── uploads/                   # Uploaded static assets
│   ├── logo_payslip.png, stamp.png, stamp_page.png
│   └── composer.json
├── src/
│   ├── App.jsx, main.jsx, styles.css
│   ├── components/                # 16 shared components (Layout, Login, AttendanceSheetView, EmployeeDetailsModal, etc.)
│   ├── pages/
│   │   ├── HR/                    # 12 HR pages
│   │   └── Employee/              # 7 Employee pages
│   ├── hooks/                     # useAttendanceTimer, useIdleActivityTracker, useVisibilityPolling
│   ├── services/                  # api.js, notificationService.js
│   ├── store/                     # index.js, authSlice.js, apiSlice.js
│   ├── utils/                     # attendanceHelpers, audioHelper, deviceInfo, geoLocation, speechHelper
│   └── data/                      # motivationQuotes.js
├── public/                        # Fonts (Colasta, Humane), logos, forest-bg.png, login-background.mp4
├── scripts/                       # Cron, worker, index setup, backup/restore, migration helpers
└── package.json, vite.config.js, .env.example
```

---

## 4. Architecture Analysis

### 4.1 Frontend Architecture
- **Entry & Shell**: `src/main.jsx` mounts Redux `Provider` + `BrowserRouter` + `App`. `App.jsx` revalidates the session on startup via `/me.php` (`useGetMeQuery`), hydrates theme/sound/voice state into `authSlice`, mounts `EmployeePresenceWatcher` for employees, and routes to `HrRoutes` or `EmpRoutes` wrapped in `Layout`.
- **State & Caching**: `apiSlice.js` wraps Axios in `axiosBaseQuery`. `src/services/api.js` enforces `API_MAX_CONCURRENT` request slotting, 5-second in-memory GET caching (bypassed for `/notifications.php`, `/attendance.php`, `/check-overdue-approvals.php`), exponential backoff retries on `503` / DB busy errors, and automatic redirect to `/login` on `401`.
- **Real-time UX**:
  - `Layout.jsx` polls `/notifications.php?summary=1&after=<cursor>` every 3s (when tab visible) / 30s (background) to trigger browser notifications, Web Audio chimes (`audioHelper.js`), and Web Speech TTS (`speechHelper.js`).
  - `useAttendanceTimer.js` computes live ticking second counters client-side from server-provided `last_resumed_at`, `clock_in_at`, and `accumulated_*_seconds` using `Asia/Kolkata` timezone math.
  - `EmployeePresenceWatcher.jsx` pauses the work timer after 30s when all HRMS browser tabs are hidden (`visibilitychange` / `pagehide` with `sendBeacon`) and resumes when visible.

### 4.2 Backend Architecture
- **Routing Pattern**: Each resource is a standalone `.php` script dispatching via HTTP method (`GET`, `POST`, `PUT`, `DELETE`, plus `_method` override) and `?action=` / `?id=` query parameters.
- **Multi-Tenancy**: `login.php` searches `users` and `employees` across registered companies from `hrms.companies` (`Worexa` -> `hrms`, `Viyana Production` -> `hrms_viyana`). The matched `company_db` and `company_slug` are embedded in the JWT claims and restored per request by `current_user()`.
- **Tenant-Specific Rules**:
  - `viyana` (`hrms_viyana`): 24/7 check-in/out without late penalties, no auto-absent marking, no breaks/presence-pause, no Holidays or Tech Squads/Departments nav routes.
  - `worexa` (`hrms`): Full shift windows, 1st/2nd/5th Saturday + Sunday week-offs, holiday overrides, lunch (60m) & evening (30m) auto-breaks, manual break requests, late check-in approvals, presence-pause, and 21:30 IST session auto-closure.
- **Exports & Documents**:
  - `payslip.php` renders print-ready HTML with embedded base64 company logo & stamp and INR number-to-words conversion.
  - `attendance-sheet.php?download=1` generates native `.xlsx` via `ZipArchive` XML (with CSV fallback).

### 4.3 Database Architecture
- MongoDB Atlas hosts two tenant databases: `hrms` (24 collections, ~18,900+ documents) and `hrms_viyana` (11 collections, ~210 documents).
- References are stored mostly as 24-hex ObjectId strings (e.g., `employee_id`, `attendance_id`, `payroll_id`, `user_id`) rather than BSON DBRefs.
- Dates are mixed: some fields use `UTCDateTime` (`created_at`, `joining_date`, `date_of_birth`), while `attendance.date`, `leaves.start_date`, `holidays.date`, and `break_sessions.started_at` use `YYYY-MM-DD` / `YYYY-MM-DD HH:MM:SS` IST strings.

---

## 5. Technical Debt & Risks Identified
1. **Duplicate Business Logic**: `dashboard.php`, `attendance.php`, and `services/AttendanceService.php` duplicate timer/break helper functions (`dashEnrichWorkedDuration` vs `enrichWorkedDuration` vs `calcLiveDurations`).
2. **Legacy Plaintext Password Field**: Some older MongoDB `users`/`employees` documents contain a `plain_password` field alongside bcrypt `password` (stripped on output, should NOT be migrated to PostgreSQL).
3. **Inline Base64 Avatars**: `employees.profile_image` stores base64 data URIs directly on employee documents; `employees.php?action=avatar&id=...` serves them as cached binary responses.
4. **Notification Table Growth**: `hrms.notifications` has 8,684+ rows serving both user alerts and HR activity logs (`user_id: ""`, `role: "hr"`).
5. **No Database Foreign Keys**: Deletion or renaming (e.g. department rename in `departments.php`) relies on application-level string cascades.
6. **Legacy Unused User Fields**: `hrms.users` contains an anomalous ``'`'`` subdocument key on one admin record.
7. **Broken Client-Side Reference in `Layout.jsx` / `AttendanceSheetView.jsx`**: Legacy `.php` URLs and query parameters (`?action=`, `?id=`) must be cleanly mapped to versioned REST `/api/v1/...` endpoints.
