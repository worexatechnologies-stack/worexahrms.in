# Security Architecture & Controls

## 1. Authentication & Password Handling

- **Backward-Compatible PHP `$2y$` Verification**: `AuthService.verifyAndMaybeRehashPassword` normalizes legacy PHP `$2y$` bcrypt hashes to `$2b$` for `bcryptjs` verification and transparently upgrades hashes to cost-12 `$2b$` upon first successful login.
- **Plaintext Passwords Removed**: Legacy `plain_password` fields were excluded during migration and are never stored in PostgreSQL.
- **Dual Token Handling**: Access JWT (`1d`) + cryptographically random SHA-256 hashed Refresh Token (`30d`, stored in `refresh_tokens` with rotation & revocation) delivered via `HttpOnly` cookies (`hrms_access_token`, `hrms_refresh_token`) alongside `Authorization: Bearer` support.
- **Brute-Force Protection**: Failed login attempts are tracked in `login_attempts` (IP + email sliding window) alongside global HTTP rate limiting (`@nestjs/throttler`: 180 req/min).

## 2. Authorization & Tenant Boundaries

- **RBAC**: `@Roles('hr')` / `@Roles('employee')` enforced server-side by `RolesGuard`, plus route guards (`RoleGuard`) on the Next.js frontend.
- **Self-Access Scoping**: Employees can only query their own published payroll (`status: { not: 'draft' }`), own attendance sheet (`user.id`), own leaves, and own notifications.
- **Strict Tenant Filtering**: Every Prisma query filters explicitly by `companyId: user.companyId` derived from signed JWT claims — client requests cannot spoof tenant IDs.

## 3. Transport, Headers & Validation

- **Security Headers**: `helmet()` configured globally in `apps/api/src/main.ts`.
- **Input Validation**: Global `ValidationPipe({ whitelist: true, transform: true })` strips unknown fields and validates DTOs via `class-validator`.
- **SQL Injection Prevention**: All queries use parameterized Prisma ORM APIs.
- **Audit Logging**: Sensitive mutations (login, employee updates, payroll generation/publish, leave/WFH decisions, manual attendance overrides) emit structured records into `audit_logs`.
