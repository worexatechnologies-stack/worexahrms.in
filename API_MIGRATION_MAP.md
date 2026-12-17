# API MIGRATION MAP (PHP → NestJS `/api/v1`)

All NestJS endpoints live under global prefix `/api/v1`, use DTO validation (`class-validator` + `ValidationPipe`), standardized JSON envelopes (`{ success: true, message, data }` / `{ success: false, message, errors }`), JWT `HttpOnly` cookie + Bearer authentication (`JwtAuthGuard`), and role enforcement (`RolesGuard` + `@Roles('hr')`).

---

## 1. Authentication & User Profile

| Legacy PHP Endpoint | Method | Auth | NestJS Endpoint | Notes |
|---|---|---|---|---|
| `/api/login.php` | `POST` | Public (Rate-limited) | `POST /api/v1/auth/login` | Verifies `$2y$`/`$2b$` password across tenants, sets `hrms_token` (+ refresh cookie), logs `login_attempts`, handles employee login HR notifications & post-deadline late-approval notice |
| `/api/logout.php` | `POST` | Public/Auth | `POST /api/v1/auth/logout` | Clears auth cookies & revokes refresh token |
| `POST /api/v1/auth/refresh` | `POST` | Refresh Cookie | `POST /api/v1/auth/refresh` | New: rotates JWT refresh token safely |
| `/api/me.php` | `GET` | Any Auth | `GET /api/v1/auth/me` | Returns current HR user or employee profile + sound/voice settings |
| `/api/me.php` | `PUT` | Any Auth | `PUT /api/v1/auth/me` | Updates `sound_enabled`, `voice_enabled`, `voice_volume`, `selected_voice` |
| `/api/webauthn.php?action=challenge` | `GET` | Public | `GET /api/v1/auth/webauthn/challenge` | Generates 5-min TTL challenge |
| `/api/webauthn.php?action=has_credential` | `GET` | Public | `GET /api/v1/auth/webauthn/has-credential` | Checks registered credential by email |
| `/api/webauthn.php?action=register` | `POST` | Any Auth | `POST /api/v1/auth/webauthn/register` | Stores credential for user |
| `/api/webauthn.php?action=authenticate\|login` | `POST` | Public | `POST /api/v1/auth/webauthn/login` | Authenticates credential & issues JWT cookies |
| `/api/webauthn.php?action=remove` | `DELETE` | Any Auth | `DELETE /api/v1/auth/webauthn/credential` | Removes user credentials |

---

## 2. Dashboard, Activity Logs & Overdue Check

| Legacy PHP Endpoint | Method | Auth | NestJS Endpoint |
|---|---|---|---|
| `/api/dashboard.php?range=...` | `GET` | Any Auth | `GET /api/v1/dashboard` |
| `/api/activity-log.php` | `GET` | HR | `GET /api/v1/activity-logs` |
| `/api/check-overdue-approvals.php` | `GET` | HR | `GET /api/v1/approvals/overdue` |
| `/api/check-overdue-approvals.php?action=unlock` | `POST` | HR | `POST /api/v1/approvals/overdue/unlock` |

---

## 3. Employees

| Legacy PHP Endpoint | Method | Auth | NestJS Endpoint |
|---|---|---|---|
| `/api/employees.php` | `GET` | Any Auth | `GET /api/v1/employees` |
| `/api/employees.php?id=:id` | `GET` | Any Auth | `GET /api/v1/employees/:id` |
| `/api/employees.php?action=departments` | `GET` | Any Auth | `GET /api/v1/employees/departments` |
| `/api/employees.php?action=avatar&id=:id` | `GET` | Any Auth | `GET /api/v1/employees/:id/avatar` |
| `/api/employees.php?action=debug_image` | `GET` | HR | `GET /api/v1/employees/debug-image` |
| `/api/employees.php` | `POST` | HR | `POST /api/v1/employees` (multipart/JSON) |
| `/api/employees.php?action=upload_photo` | `POST` | Any Auth | `POST /api/v1/employees/upload-photo` |
| `/api/employees.php?id=:id` (`PUT` or `POST _method=PUT`) | `PUT`/`POST` | HR | `PUT /api/v1/employees/:id` (multipart/JSON) |
| `/api/employees.php?id=:id` | `DELETE` | HR | `DELETE /api/v1/employees/:id` |

---

## 4. Departments & Teams

| Legacy PHP Endpoint | Method | Auth | NestJS Endpoint |
|---|---|---|---|
| `/api/departments.php` / `?id=:id` | `GET` | Any Auth | `GET /api/v1/departments`, `GET /api/v1/departments/:id` |
| `/api/departments.php?seed=1` | `GET`/`POST` | HR | `POST /api/v1/departments/seed` |
| `/api/departments.php` | `POST` | HR | `POST /api/v1/departments` |
| `/api/departments.php?id=:id` | `PUT` | HR | `PUT /api/v1/departments/:id` |
| `/api/departments.php?id=:id` | `DELETE` | HR | `DELETE /api/v1/departments/:id` |
| `/api/teams.php` / `?id=:id` | `GET` | Any Auth | `GET /api/v1/teams`, `GET /api/v1/teams/:id` |
| `/api/teams.php?seed=1` | `GET`/`POST` | HR | `POST /api/v1/teams/seed` |
| `/api/teams.php` | `POST` | HR | `POST /api/v1/teams` |
| `/api/teams.php?id=:id` | `PUT` | HR | `PUT /api/v1/teams/:id` |
| `/api/teams.php?id=:id` | `DELETE` | HR | `DELETE /api/v1/teams/:id` |

---

## 5. Attendance, Breaks, Meetings & Daily Work Sheet

| Legacy PHP Endpoint | Method | Auth | NestJS Endpoint |
|---|---|---|---|
| `/api/attendance.php` | `GET` | Any Auth | `GET /api/v1/attendance` |
| `/api/attendance.php?today=1` | `GET` | Employee | `GET /api/v1/attendance/today` |
| `/api/attendance.php?settings=1` | `GET` | Any Auth | `GET /api/v1/attendance/settings` |
| `/api/attendance.php?settings=1` | `PUT` | HR | `PUT /api/v1/attendance/settings` |
| `/api/attendance.php` | `POST` | HR | `POST /api/v1/attendance` (manual upsert) |
| `/api/attendance.php?id=:id` | `PUT` | HR | `PUT /api/v1/attendance/:id` |
| `/api/attendance.php?task_update=1` | `PUT` | Employee | `PUT /api/v1/attendance/task-update` |
| `/api/attendance.php?action=checkin` | `POST` | Employee | `POST /api/v1/attendance/checkin` |
| `/api/attendance.php?action=checkout` | `POST` | Employee | `POST /api/v1/attendance/checkout` |
| `/api/attendance.php?action=start_break` | `POST` | Employee | `POST /api/v1/attendance/start-break` |
| `/api/attendance.php?action=end_break` | `POST` | Employee | `POST /api/v1/attendance/end-break` |
| `/api/attendance.php?action=start_meeting` | `POST` | Employee | `POST /api/v1/attendance/start-meeting` |
| `/api/attendance.php?action=end_meeting` | `POST` | Employee | `POST /api/v1/attendance/end-meeting` |
| `/api/attendance.php?action=request_break` | `POST` | Employee | `POST /api/v1/attendance/request-break` |
| `/api/attendance.php?action=request_meeting` | `POST` | Employee | `POST /api/v1/attendance/request-meeting` |
| `/api/attendance.php?action=request_checkout_undo` | `POST` | Employee | `POST /api/v1/attendance/request-checkout-undo` |
| `/api/attendance.php?action=extend_break` | `POST` | HR | `POST /api/v1/attendance/extend-break` |
| `/api/attendance.php?action=approve_late_checkin` | `POST` | HR | `POST /api/v1/attendance/approve-late-checkin` |
| `/api/attendance.php?action=reject_late_checkin` | `POST` | HR | `POST /api/v1/attendance/reject-late-checkin` |
| `/api/attendance.php?action=approve_break` | `POST` | HR | `POST /api/v1/attendance/approve-break` |
| `/api/attendance.php?action=reject_break` | `POST` | HR | `POST /api/v1/attendance/reject-break` |
| `/api/attendance.php?action=approve_all_breaks` | `POST` | HR | `POST /api/v1/attendance/approve-all-breaks` |
| `/api/attendance.php?action=hr_pause_timer` | `POST` | HR | `POST /api/v1/attendance/hr-pause-timer` |
| `/api/attendance.php?action=hr_resume_timer` | `POST` | HR | `POST /api/v1/attendance/hr-resume-timer` |
| `/api/attendance.php?action=auto_pause_timer` | `POST` | Employee | `POST /api/v1/attendance/auto-pause-timer` |
| `/api/attendance.php?action=employee_resume_timer` | `POST` | Employee | `POST /api/v1/attendance/employee-resume-timer` |
| `/api/attendance.php?action=employee_presence_pause` | `POST` | Employee | `POST /api/v1/attendance/employee-presence-pause` |
| `/api/attendance.php?action=employee_presence_resume` | `POST` | Employee | `POST /api/v1/attendance/employee-presence-resume` |
| `/api/attendance-sheet.php` | `GET` | Any Auth | `GET /api/v1/attendance-sheet` (`?download=1` returns `.xlsx`) |
| `/api/attendance-sheet.php?task_status=1` | `PUT` | Employee | `PUT /api/v1/attendance-sheet/task-status` |

---

## 6. Leaves, WFH, Holidays

| Legacy PHP Endpoint | Method | Auth | NestJS Endpoint |
|---|---|---|---|
| `/api/leaves.php` | `GET` | Any Auth | `GET /api/v1/leaves` |
| `/api/leaves.php` | `POST` | Any Auth | `POST /api/v1/leaves` |
| `/api/leaves.php?id=:id` | `PUT` | HR | `PUT /api/v1/leaves/:id` |
| `/api/wfh.php` | `GET` | Any Auth | `GET /api/v1/wfh` |
| `/api/wfh.php` | `POST` | Any Auth | `POST /api/v1/wfh` |
| `/api/wfh.php?id=:id` | `PUT` | HR | `PUT /api/v1/wfh/:id` |
| `/api/wfh.php?action=live_status` | `GET` | HR | `GET /api/v1/wfh/live-status` |
| `/api/wfh.php?action=my_status_today` | `GET` | Any Auth | `GET /api/v1/wfh/my-status-today` |
| `/api/wfh.php?action=submit_status` | `POST` | Any Auth | `POST /api/v1/wfh/submit-status` |
| `/api/wfh.php?action=hr_force_stop_wfh` | `POST` | HR | `POST /api/v1/wfh/force-stop` |
| `/api/wfh.php?action=request_sleep_mode` | `POST` | Employee | `POST /api/v1/wfh/request-sleep-mode` |
| `/api/wfh.php?action=decide_sleep_mode` | `POST` | HR | `POST /api/v1/wfh/decide-sleep-mode` |
| `/api/holidays.php` | `GET` | Any Auth | `GET /api/v1/holidays` |
| `/api/holidays.php` | `POST` | HR | `POST /api/v1/holidays` |
| `/api/holidays.php?id=:id` | `PUT` | HR | `PUT /api/v1/holidays/:id` |
| `/api/holidays.php?id=:id` | `DELETE` | HR | `DELETE /api/v1/holidays/:id` |

---

## 7. Payroll & Payslips

| Legacy PHP Endpoint | Method | Auth | NestJS Endpoint |
|---|---|---|---|
| `/api/payroll.php` | `GET` | Any Auth | `GET /api/v1/payroll` |
| `/api/payroll.php?action=check_monthly_due` | `GET` | HR | `GET /api/v1/payroll/check-monthly-due` |
| `/api/payroll.php` | `POST` | HR | `POST /api/v1/payroll` |
| `/api/payroll.php?action=bulk_generate` | `POST` | HR | `POST /api/v1/payroll/bulk-generate` |
| `/api/payroll.php?action=update&id=:id` / `PUT` | `POST`/`PUT` | HR | `PUT /api/v1/payroll/:id` |
| `/api/payroll.php?action=publish&id=:id` | `POST` | HR | `POST /api/v1/payroll/:id/publish` |
| `/api/payroll.php?action=publish_all` | `POST` | HR | `POST /api/v1/payroll/publish-all` |
| `/api/payroll.php?id=:id` | `DELETE` | HR | `DELETE /api/v1/payroll/:id` |
| `/api/payslip.php?id=:id` | `GET` | Any Auth (scoped) | `GET /api/v1/payslips/:payrollId/html` (returns styled printable HTML) |

---

## 8. Notifications, Recruitment, Performance, Helpdesk, Health

| Legacy PHP Endpoint | Method | Auth | NestJS Endpoint |
|---|---|---|---|
| `/api/notifications.php` | `GET` | Any Auth | `GET /api/v1/notifications` (`?summary=1` -> `/notifications/summary`) |
| `/api/notifications.php?id=:id` | `PUT` | Any Auth | `PUT /api/v1/notifications/:id/read` |
| `/api/notifications.php?all=1` | `PUT` | Any Auth | `PUT /api/v1/notifications/read-all` |
| `/api/notifications.php?view=:type` | `PUT` | HR | `PUT /api/v1/notifications/mark-viewed/:type` |
| `/api/notifications.php?id=:id` | `DELETE` | Any Auth | `DELETE /api/v1/notifications/:id` |
| `/api/notifications.php` (`?purge=1`) | `DELETE` | HR / Any | `DELETE /api/v1/notifications` / `DELETE /api/v1/notifications/purge` |
| `/api/recruitment.php` (`pipeline`, `add_candidate`, `update_candidate`, `delete_candidate`, `jobs`, `apply`, `stats`, etc.) | CRUD | HR / Auth | `/api/v1/recruitment/pipeline`, `/candidates`, `/jobs`, `/stats` |
| `/api/performance.php` (`goals`, `stats`, `reviews`, `create_review`, `submit_review`) | CRUD | Any Auth / HR | `/api/v1/performance/goals`, `/stats`, `/reviews` |
| `/api/helpdesk.php` (tickets, comments, stats) | CRUD | Any Auth / HR | `/api/v1/helpdesk/tickets`, `/tickets/:id/comments`, `/stats` |
| — | `GET` | Public | `GET /api/v1/health` (DB & app liveness check) |
