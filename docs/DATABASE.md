# HRMS Database Architecture (PostgreSQL 18)

The project maintains two PostgreSQL 18 databases on `localhost:5433`:

1. **`worexa_hrms` (Prisma ORM `DATABASE_URL`)**: Production-migrated multi-tenant database holding live `worexa` and `viyana` company records (`apps/api/prisma/schema.prisma`).
2. **`worexa_hrms_typeorm` (TypeORM `TYPEORM_DATABASE_URL`)**: New 3-tier **Super Admin → Admin → Employee** PostgreSQL database without subscription/billing tables (`apps/api/src/infrastructure/typeorm/`).

## TypeORM 3-Tier Architecture (`worexa_hrms_typeorm`)

- **DataSource & Migrations**: `apps/api/src/infrastructure/typeorm/data-source.ts`, `migrations/*`, `seed/seed-super-admin.ts`
- **Tier 1 — Super Admin (Platform Scope)**: `super_admins`, `platform_audit_logs`, `support_impersonation_sessions`
- **Tier 2 — Admin & RBAC (Tenant Scope)**: `companies`, `permissions`, `company_roles`, `role_permissions`, `users`
- **Tier 3 — Employee & HRMS Operations (Tenant Scope)**: `employees` (with `manager_id` self-FK), `departments`, `teams`, `team_members`, `attendance_records`, `break_sessions`, `break_requests`, `leaves`, `wfh_requests`, `wfh_status_updates`, `wfh_sleep_requests`, `holidays`, `payrolls`, `payslips`, `job_postings`, `applicants`, `goals`, `performance_reviews`, `helpdesk_tickets`, `helpdesk_ticket_comments`, `notifications`, `company_settings`, `audit_logs`, `background_jobs`, `refresh_tokens`, `login_attempts`, `device_tokens`, `webauthn_credentials`, `webauthn_challenges`

### CLI Commands (`apps/api`)
```bash
npm run typeorm:migrate --workspace=@hrms/api
npm run typeorm:seed --workspace=@hrms/api
npm run typeorm:show --workspace=@hrms/api
```
