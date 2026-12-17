# MIGRATION PLAN — Phased Execution Strategy

## 1. Execution Sequence

1. **Stage A — Project Audit** *(Completed)*: Inspect full React, PHP, and MongoDB Atlas codebase; produce `PROJECT_AUDIT.md`, `HRMS_FEATURE_INVENTORY.md`, `API_MIGRATION_MAP.md`, `DATABASE_MIGRATION_MAP.md`, and `MIGRATION_PLAN.md`.
2. **Stage B — Monorepo & Architecture Setup**: Create `hrms/` workspace (`apps/web`, `apps/api`, `packages/shared`, `migration`, `docs`) with compatible TypeScript, NestJS, Prisma, and Next.js App Router configurations.
3. **Stage C — Database Foundation**: Provision `worexa_hrms` database on PostgreSQL (`localhost:5433`), author comprehensive `schema.prisma`, generate & apply initial Prisma migrations, verify constraints/indexes.
4. **Stage D — NestJS Backend Migration**: Implement modular NestJS REST API (`/api/v1/*`) with Swagger (`/api/docs`), DTO validation (`class-validator`), JWT auth (`HttpOnly` access + refresh cookies, `$2y$` bcrypt compatibility), RBAC (`RolesGuard`), rate limiting (`@nestjs/throttler`), structured logging, audit logging, file upload/avatar serving, XLSX export, HTML payslip rendering, and scheduled cron/background tasks (`@nestjs/schedule`).
5. **Stage E — Next.js Frontend Migration**: Migrate all 19 HR & Employee pages, 16 components, Redux Toolkit / RTK Query store, hooks (`useAttendanceTimer`, `useIdleActivityTracker`, `useVisibilityPolling`), services (`notificationService`, audio/speech helpers), assets/fonts, and `styles.css` (light/dark themes) into Next.js App Router + TypeScript with complete visual & functional parity.
6. **Stage F — Integration**: Connect `apps/web` to `apps/api` via configurable `NEXT_PUBLIC_API_URL`, validate CORS, cookies, token refresh, multipart uploads, payslip previews, and XLSX downloads.
7. **Stage G — Safe MongoDB-to-PostgreSQL Data Migration**: Build idempotent migration system (`export` -> `transform` -> `load` -> `validate` -> `DATA_MIGRATION_REPORT.md`) supporting `--dry-run`, batching, resume, and count/relationship/monetary verification without modifying MongoDB Atlas.
8. **Stage H — Testing & QA**: Run NestJS unit/integration tests, Next.js TypeScript & production build checks, and Playwright end-to-end tests across critical HRMS flows.
9. **Stage I — Environment & Deployment**: Finalize `.env.example`, `docker-compose.yml`, Dockerfiles, health checks, and scripts.
10. **Stage J — Complete Documentation & Final Verification**: Author all `docs/*.md` files reflecting actual implemented code and verify all acceptance criteria.

---

## 2. Testing & Verification Strategy
- **Backend**: Jest unit/integration tests for auth (`$2y$` verification + JWT cookies), attendance state machine, payroll decimal arithmetic, and RBAC guards + Swagger schema verification.
- **Database**: Prisma schema validation, migration execution, foreign key & unique constraint checks, migration validator comparing MongoDB vs PostgreSQL counts, IDs, sums, and dates.
- **Frontend**: `tsc --noEmit`, `next build`, and Playwright E2E verification against live NestJS + PostgreSQL (login, dashboard, employee CRUD, attendance check-in/out, leave apply/approve, payroll generate/publish/payslip, logout).

---

## 3. Rollback Strategy
- Legacy React + PHP + MongoDB files in `public_html/` remain completely untouched and MongoDB Atlas is strictly read-only throughout migration.
- If any issue arises post-cutover, DNS/reverse-proxy routing can be switched back to the PHP API + static Vite build (`dist/`) immediately with zero data loss in MongoDB.
