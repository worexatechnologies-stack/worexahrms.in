# HRMS System Architecture

## 1. High-Level Topology

```text
Browser / Client (React 19 + Redux Toolkit + Tailwind CSS v4)
        |
        | HTTP / Cookies / Bearer JWT (Next.js App Router :3000)
        v
Next.js Rewrite Proxy (/api/v1/*)
        |
        | REST JSON / Swagger OpenAPI (:4000)
        v
NestJS 11 REST API (/api/v1) — DDD + Clean Architecture + Pure DSA Modules
  ├── Core & Infrastructure (Decorators, Filters, Guards, DomainError, PrismaService, AuditService)
  ├── Shared Utilities (IST date/time helpers, uniform ApiEnvelope response helpers)
  ├── Modules:
  │   ├── auth/ (JWT Access + HttpOnly Refresh Rotation + $2y$ Bcrypt + WebAuthn + Guard delegation)
  │   ├── employees/ (Domain Repo Interface + Prisma Repo + Org Hierarchy Forest/Cycle-Check DSA)
  │   ├── departments/ (Departments + Teams management)
  │   ├── attendance/ (SRP Punch/Breaks/Presence Services + Engine + Overtime/Overlap/WorkingHours DSA)
  │   ├── attendance-sheet/ (Monthly Matrix + Summary/Week-Off DSA + ExcelJS .xlsx Exporter)
  │   ├── leave-management/ (Leaves + WFH + Sweep-Line Date Interval Overlap DSA)
  │   ├── holidays/ (Company holiday calendars & tenant rules)
  │   ├── payroll/ (Repository Interface + Prisma Repo + Decimal/Cent Salary/Deductions DSA + HTML Renderer)
  │   ├── recruitment/, performance/, helpdesk/, notifications/, health/
  │   └── reports/ (Executive & Self-Service Dashboards + Activity Logs + Overdue Approvals)
        |
        | Prisma ORM 6.19
        v
PostgreSQL 18 (Database: worexa_hrms)
```

## 2. Monorepo & Shared Workspace Packages

| Package | Responsibility |
|---|---|
| `@hrms/shared-types` | Domain roles, tenant slugs, statuses, intervals, and hierarchy types (`AuthUser`, `OrgNode`, `DateRangeInterval`, `TimeIntervalSeconds`) |
| `@hrms/api-contracts` | Strict REST envelope & DTO response contracts (`ApiEnvelope<T>`, `PaginationMeta`, `LoginResponseContract`, `PayrollRecordContract`, `AttendanceRecordContract`, `LeaveRecordContract`) |
| `@hrms/validation` | Shared regex & pure predicate validators (`ISO_DATE_RE`, `YEAR_MONTH_RE`, `TIME_HM_RE`, `UUID_RE`, `isValidIsoDate`, `isValidEmailFormat`, etc.) |
| `@hrms/shared-utils` | Deterministic pure utilities & $O(N)$ map/group helpers (`formatHmsFromSeconds`, `padTimeToHms`, `timeStringToSeconds`, `indexByKey`, `groupByKey`) |
| `@hrms/shared` | Attendance threshold constants (`ALLOWED_BREAK_MINUTES`, `DEFAULT_ATTENDANCE_CONFIG`, etc.) + backward-compatible re-exports |

## 3. Backend DDD & Clean Architecture Layers (`apps/api/src/modules/*`)

- **`core/`**: `decorators/`, `guards/`, `interceptors/`, `filters/`, `pipes/`, `middleware/`, `exceptions/`, `authorization/`, `tenancy/`, `constants/`.
- **`infrastructure/`**: `database/` (`prisma.service.ts`, `prisma-extension.ts`), `logging/` (`audit.module.ts`, `audit.service.ts`), `cache/`, `storage/`, `mail/`, `queue/`, `monitoring/`, `transactions/`.
- **`shared/`**: `algorithms/`, `utils/`, `time/`, `response/`.
- **`domain/`**: Entities, repository interface symbols (`EMPLOYEE_REPOSITORY`, `PAYROLL_REPOSITORY`), zero dependency on Prisma or NestJS HTTP primitives.
- **`algorithms/`**: Pure, side-effect-free TypeScript DSA modules verified by unit tests:
  - `org-hierarchy.algorithm.ts`: $O(V + E)$ adjacency forest construction (`buildOrgHierarchyForest`), cycle prevention (`wouldCreateCycle`), ancestor/descendant traversals.
  - `working-hours.calculator.ts`, `overtime.calculator.ts`, `shift-overlap.validator.ts`: Interval merging ($O(N \log N)$), overlap detection, deterministic break & net working seconds computation.
  - `leave-interval.algorithm.ts`: Sorted sweep-line interval overlap detection ($O(N)$ sorted scan) & working-day counting.
  - `salary.calculator.ts`, `deductions.calculator.ts`, `payroll-summary.algorithm.ts`: Integer-cent decimal-safe arithmetic eliminating IEEE-754 float drift.
  - `attendance-summary.algorithm.ts`: Scheduled week-off calendar evaluation & single-pass summary aggregation.
- **`application/`**: Use-case orchestration services (`EmployeesService`, `AttendanceService` facade -> `AttendancePunchService` / `AttendanceBreaksService` / `AttendancePresenceService`, `PayrollService`, `LeavesService`, `WfhService`, etc.) and `class-validator` DTOs.
- **`infrastructure/`**: Prisma repositories (`PrismaEmployeeRepository`, `PrismaPayrollRepository`), ExcelJS exporter, HTML payslip renderer.
- **`presentation/`**: Thin REST controllers & guards delegating cleanly to application services (zero direct DB access).

## 4. Frontend Feature-Based Architecture (`apps/web/src/`)

- **`app/`**: Next.js 16 App Router `(auth)/login`, `(dashboard)/*`, `error.tsx`, `loading.tsx`, `not-found.tsx`, plus `src/middleware.ts`.
- **`features/`**: Self-contained domain slices with explicit `index.ts` barrels:
  `auth`, `dashboard`, `employees`, `attendance`, `attendance-sheet`, `leave-management`, `payroll`, `organization`, `holidays`, `recruitment`, `performance`, `helpdesk`, `documents`, `notifications`, `reports`.
- **`components/`**: Shared UI primitives (`ui/`, `forms/`, `tables/`, `feedback/`, `navigation/`).
- **`layouts/`**: Shared portal shell (`AppLayout`).
- **`lib/`**: Modular frontend utilities (`api/`, `auth/`, `errors/`, `formatting/`, `permissions/`).
- **`store/`**: Redux Toolkit + RTK Query (`api/apiSlice.ts`, `slices/authSlice.ts`, `store.ts`).
- **`contexts/`, `providers/`, `styles/`, `types/`**: Global context, `AppProviders`, `styles/globals.css`, and shared frontend types.

## 5. Multi-Tenant Isolation & Boundary Verification

- Unified PostgreSQL database `worexa_hrms` isolates `worexa` and `viyana` via `company_id UUID` foreign keys and tenant-specific rules (`viyana` weekend/break rules vs `worexa` 1st/2nd/5th Saturday week-offs & break windows).
- Automated static verification (`node scripts/audit-architecture.mjs`) guarantees:
  - **0 circular dependencies** across `@hrms/api`, `@hrms/web`, and `packages/*`.
  - **0 Prisma/DB leaks** inside Next.js, pure `algorithms/`, `domain/`, or `presentation/`.
