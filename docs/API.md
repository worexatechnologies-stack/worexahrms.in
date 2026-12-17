# HRMS REST API Architecture (NestJS 11 + Swagger OpenAPI)

- **Base Prefix**: `/api/v1`
- **Swagger UI**: `http://localhost:4000/api/docs`
- **Global Pipeline**: `RequestIdMiddleware` -> `LoggingInterceptor` -> `ThrottlerGuard` -> `JwtAuthGuard` -> `RolesGuard` -> `ValidationPipe` -> `AllExceptionsFilter`

## API Modules
- `/api/v1/auth/*` — Login (`$2y$` PHP bcrypt compatible), refresh cookie rotation, WebAuthn credentials, preferences
- `/api/v1/employees/*` — Directory, profile CRUD, password reset, manager hierarchy tree (`/employees/hierarchy`)
- `/api/v1/departments/*` & `/api/v1/teams/*` — Department and team management
- `/api/v1/attendance/*` — Check-in/out, breaks/meetings, HR pause/resume, idle presence monitor, late check-in approvals, engine status
- `/api/v1/attendance-sheet/*` — Monthly attendance grid & `.xlsx` Excel export
- `/api/v1/leaves/*` & `/api/v1/wfh/*` — Leave requests with overlap checks, WFH requests, and status updates
- `/api/v1/holidays/*` — Company holiday schedules
- `/api/v1/payroll/*` — Monthly due check, bulk draft generation, single payslip CRUD, publish, HTML payslip view
- `/api/v1/recruitment/*`, `/api/v1/performance/*`, `/api/v1/helpdesk/*`, `/api/v1/documents/*`, `/api/v1/notifications/*`, `/api/v1/dashboard/*`, `/api/v1/activity-logs/*`, `/api/v1/approvals/*`, `/api/v1/health`
