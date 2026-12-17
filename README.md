# Worexa HRMS (Next.js + NestJS + Prisma + PostgreSQL)

Modernized multi-tenant Human Resource Management System migrated from legacy React.js (Vite) + PHP + MongoDB to **Next.js 16 (App Router, TypeScript)**, **NestJS 11 REST API (`/api/v1`)**, **Prisma ORM 6.19**, and **PostgreSQL 18**.

## Architecture

- `apps/web`: Next.js 16 App Router frontend organized by feature modules (`src/features/{auth,dashboard,employees,attendance,leave-management,payroll,organization,talent-performance,operations,notifications}`), shared `src/components/{ui,tables}`, `src/layouts/AppLayout.tsx`, Redux Toolkit / RTK Query, and Tailwind CSS v4. Proxies `/api/v1/*` to NestJS and never connects directly to PostgreSQL.
- `apps/api`: NestJS 11 Clean Architecture / DDD backend organized under `core/`, `infrastructure/`, `shared/`, and `modules/` (`auth`, `employees`, `departments`, `attendance`, `attendance-sheet`, `leave-management`, `holidays`, `payroll`, `recruitment`, `performance`, `helpdesk`, `notifications`, `reports`, `health`) with pure unit-tested DSA algorithm modules, Prisma repositories, Swagger OpenAPI (`/api/docs`), `class-validator` DTO validation, `@Cron('*/5 * * * *')` attendance engine, ExcelJS `.xlsx` export, and printable HTML payslips.
- `packages/*`: Shared monorepo foundation (`@hrms/shared-types`, `@hrms/api-contracts`, `@hrms/validation`, `@hrms/shared-utils`, `@hrms/shared`).
- `migration`: Safe idempotent MongoDB -> PostgreSQL backup, dry-run, migration, and reconciliation tools (`@hrms/migration`).

## Prerequisites

- Node.js 22+ & npm
- PostgreSQL 16+ / 18+ (database `worexa_hrms`)

## Local Development

```bash
# 1. Install workspace dependencies
npm install

# 2. Build shared packages & run Prisma migrations
npm run build --workspace=@hrms/shared-types
npm run build --workspace=@hrms/api-contracts
npm run build --workspace=@hrms/validation
npm run build --workspace=@hrms/shared-utils
npm run build --workspace=@hrms/shared
npx prisma generate --schema=apps/api/prisma/schema.prisma
npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma

# 3. Start NestJS API (:4000) and Next.js Web (:3000)
npm run dev --workspace=@hrms/api
npm run dev --workspace=@hrms/web
```

- Web App: `http://localhost:3000`
- REST API: `http://localhost:4000/api/v1`
- Swagger UI: `http://localhost:4000/api/docs`

## Testing & Verification

```bash
# NestJS Unit Tests
npm run test --workspace=@hrms/api

# Next.js Typecheck & Production Build
npm run typecheck --workspace=@hrms/web
npm run build --workspace=@hrms/web

# Architecture & Circular Dependency Audit
npm run audit:arch

# Full Verification (packages + API + Web + tests + audit)
npm run verify:all

# End-to-End Playwright Suite
npm run test:e2e
```

## MongoDB -> PostgreSQL Data Migration

```bash
npm run migrate:backup --workspace=@hrms/migration
npm run migrate:dry-run --workspace=@hrms/migration
npm run migrate:run --workspace=@hrms/migration
npm run migrate:validate --workspace=@hrms/migration
```

See [DATA_MIGRATION_REPORT.md](./DATA_MIGRATION_REPORT.md), [PROJECT_AUDIT.md](./PROJECT_AUDIT.md), [API_MIGRATION_MAP.md](./API_MIGRATION_MAP.md), and `docs/` for architecture, security, and deployment guides.
