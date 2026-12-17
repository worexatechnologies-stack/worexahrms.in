# HRMS FEATURE INVENTORY

Complete inventory of all existing modules, routes, actions, role permissions, business workflows, and integrations observed in `src/` and `api/`.

---

## 1. User Roles & Tenant Matrix

| Role | Description | Tenants |
|---|---|---|
| `hr` | HR Administrator / Operations Lead | `worexa` (`hrms`), `viyana` (`hrms_viyana`) |
| `employee` | Staff Member | `worexa` (`hrms`), `viyana` (`hrms_viyana`) |

**Tenant Feature Differences (`viyana` vs `worexa`)**:
- `viyana` hides `/departments` and `/holidays` routes & sidebar items.
- `viyana` disables break rules, scheduled lunch/evening breaks, late check-in penalties, auto-absent marking, and automatic browser tab presence-pause.

---

## 2. Module Inventory

### Module 1: Authentication & Session Management
- **Routes**: `/login`
- **Components**: `Login.jsx`, `EmployeePresenceWatcher.jsx`, `NotificationSettingsModal.jsx`
- **Features**:
  - Multi-tenant email+password login (auto-resolves company across `companies`).
  - Optional geolocation capture at login + device/UA detection.
  - IP & account brute-force lockout (`login_attempts`: 30 IP fails / 5 email fails in 15 mins) + rate limiting.
  - Employee post-deadline login automatically triggers `Late Check-In Approval` HR notification (or auto-creates `late` attendance between `late_after` and `checkin_close`).
  - `HttpOnly` JWT cookie (`hrms_token`) + `/me.php` session revalidation + `/logout.php`.
  - Remember email (`localStorage`), CapsLock indicator, Forgot Password modal (HR contact workflow), daily motivational quote, live IST clock, feature showcase tabs.
  - WebAuthn credential challenge/register/authenticate/remove endpoints (`webauthn.php`).
  - User sound/voice preferences (`sound_enabled`, `voice_enabled`, `voice_volume`, `selected_voice`).

### Module 2: HR Overview Dashboard
- **Routes**: `/` (when `role === 'hr'`)
- **Pages/Components**: `pages/HR/ExecutiveDashboard.jsx`, `MonthlyPayrollPromptModal.jsx`, `HROverdueLockModal.jsx`
- **Features**:
  - Instant localStorage hydration + 5s visibility polling.
  - Workforce KPIs: Total, Active, Inactive, Present Today, Late Today, Early Checkout, Absent Today, On Leave Today, WFH Today.
  - Interactive drill-down modals for Present, Absent, On Leave, WFH, and Total Employees.
  - Attendance trend chart (`day` / `week` / `month` ranges).
  - Department/workforce breakdown donut & progress bars.
  - Recent hires & upcoming birthdays (next 30 days).
  - Pending approvals feed with one-click Approve/Reject: Leave Requests, WFH Requests, Break/Checkout-Undo/Late-Return Requests, Late Check-In Approvals.
  - Active Break Sessions monitor & Monthly Payroll Due prompt modal.

### Module 3: Employee Self-Service Dashboard
- **Routes**: `/` (when `role === 'employee'`)
- **Pages/Components**: `pages/Employee/SelfServiceDashboard.jsx`, `AttendanceShiftHub.jsx`, `AppleWatchActivityWidget.jsx`, `WorkdayActivityGraph.jsx`, `BreakActionCard.jsx`, `WelcomeTour.jsx`
- **Features**:
  - Live ticking IST work timer (`useAttendanceTimer`), productive hours, remaining hours, overtime.
  - Geolocation-assisted Check-In (Office or approved WFH auto-detection) and Check-Out.
  - Break lifecycle: Start Lunch (after 13:30 IST, 60m) / Evening Break (after 16:30 IST, 30m), End Break (with late-return HR approval workflow), Request Manual Break / Extension, Start/End Meeting (auto-extends active break).
  - Daily Task Update editor (editable until 21:30 IST, notifies HR).
  - Recent attendance list, upcoming holidays, pending leave count, today's break sessions & requests, interactive Welcome Tour.

### Module 4: Attendance Management & Daily Work Update Sheet
- **Routes**:
  - HR: `/attendance` (`pages/HR/Attendance.jsx`)
  - Employee: `/attendance` (`pages/Employee/Attendance.jsx`), `/attendance-sheet` (`pages/Employee/AttendanceSheet.jsx`)
- **Components**: `AttendanceSheetView.jsx`, `PauseResumeModal.jsx`, `EmployeePresenceWatcher.jsx`
- **Features**:
  - **HR Attendance Hub**: Paginated attendance log with search, date, status filter; manual Create/Edit attendance with explicit break intervals (`lunch`, `evening`, `break`) and net hours recalculation; HR Pause/Resume employee timer with reason; configure global attendance settings (`checkin_open`, `late_after`, `checkin_close`, `checkout_open`, `checkout_close`, `lunch_start/end/duration`, `evening_start/end/duration`, `absence_mark_after`, `office_locations`, `devices`); embedded Daily Work Update sheet per employee.
  - **Employee Attendance**: Own paginated attendance history, check-in/out, checkout-undo request, break actions.
  - **Daily Work Update Sheet (`AttendanceSheetView`)**: Full calendar month or custom `from`/`to` range matrix showing weekdays, 1st/2nd/5th Saturday & Sunday week-offs, holidays, worked off-days, check-in/out, working hours, mode (Office/WFH), work update with quick tags (`[Feature]`, `[Bug Fix]`, etc.), task status (`pending`/`completed` toggle for today), and **Excel `.xlsx` / CSV download**.

### Module 5: Employee Directory & Profiles
- **Routes**:
  - HR: `/employees` (`pages/HR/Employees.jsx`)
  - Employee: `/directory` (`pages/Employee/Directory.jsx`)
- **Components**: `EmployeeDetailsModal.jsx`, `EmployeeActionMenu.jsx`, `DataTable.jsx`
- **Features**:
  - HR CRUD: Create, Edit, Delete employees; client-side + server-side image resize/compression; avatar serving endpoint; search, department, status filters; grid/list view; pagination (25/50/100).
  - Structured 5-section profile: `personal_profile`, `emergency_contact`, `employment_details`, `compensation_details` (HR-only), `it_profile`.
  - HR Employee Detail Modal: Tabs for Profile, Attendance, Leaves, WFH, Payroll, Breaks.
  - Employee Directory: Read-only active colleagues view with sensitive fields (`basic_salary`, `compensation_details`, `date_of_birth`, `bank_account`, private profile details for other employees) stripped server-side.

### Module 6: Departments & Teams (Tech Squads)
- **Routes**: `/departments` (HR, hidden for Viyana)
- **Pages**: `pages/HR/Departments.jsx`
- **Features**:
  - Department CRUD with color badge, description, active employee count, cascade rename across employees, delete guard when active employees exist, sample seeding (`?seed=1`).
  - Team CRUD with `department`, `team_lead_id`, `member_ids`, member count, sample seeding (`?seed=1`).

### Module 7: Leave Management
- **Routes**:
  - HR: `/leaves` (`pages/HR/LeaveRequests.jsx`)
  - Employee: `/leaves` (`pages/Employee/Leaves.jsx`)
- **Features**:
  - Employee leave application (`casual`, `sick`, `earned`, `other`, `start_date`, `end_date`, `reason`), paginated history, detail modal.
  - HR filtered queue (`pending`, `approved`, `rejected`, `all`), Approve/Reject actions with instant HR/Employee notifications and sidebar unread badge clearing.

### Module 8: Work From Home (WFH) & Live Monitor
- **Routes**:
  - HR: `/wfh` (`pages/HR/WFH.jsx`)
  - Employee: `/wfh` (`pages/Employee/WFH.jsx`)
- **Components**: `WFHAttendancePanel.jsx`
- **Features**:
  - Employee WFH request submission, status timeline updates (`active`, `away`, `sleep`, custom status), Sleep Mode request (pauses timer & notifies HR), live timer integration.
  - HR WFH approval/rejection (auto-updates today's attendance `work_mode` to `wfh` if approved for today), Live WFH Status Monitor (`live_status`), Force-Stop WFH checkout, Pause/Resume timer, Approve/Reject Sleep Mode.

### Module 9: Payroll Engine & Payslips
- **Routes**:
  - HR: `/payroll` (`pages/HR/Payroll.jsx`)
  - Employee: `/payslips` (`pages/Employee/Payslips.jsx`)
- **Features**:
  - Monthly payroll due detection (`check_monthly_due`), bulk draft generation for all active employees (`bulk_generate`), single payroll creation, editing (`basic_salary`, `allowances`, `deductions`, `net_salary`), single `publish` & `publish_all` (sends employee notifications), delete payroll + linked payslip.
  - Employees strictly see only `published` payroll records (`status != 'draft'`).
  - Printable Payslip view (`payslip.php?id=...`) rendered as styled HTML with company details, employee pay profile, earnings/deductions table, net pay in INR words, company logo & authorized signatory stamp, and Print/Save PDF button.

### Module 10: Holiday Calendar
- **Routes**: `/holidays` (HR & Employee; hidden for Viyana)
- **Pages**: `pages/HR/Holidays.jsx`
- **Features**: Calendar + list view of holidays; HR create, edit, delete holidays (unique per date).

### Module 11: Reports & Activity Logs
- **Routes**: `/activity-logs` (HR only)
- **Pages**: `pages/HR/ActivityLogs.jsx`
- **Features**: Date, date-range, notification type, and text search across HR audit/activity notifications + leave summary breakdown for the same period.

### Module 12: Talent & Hiring (Recruitment ATS)
- **Routes**: `/recruitment` (HR only)
- **Pages**: `pages/HR/Recruitment.jsx`
- **Features**: Pipeline stats, stage strip (`applied`, `screening`, `interview`, `offer`/`offered`, `hired`, `rejected`), candidate search/filter/sort, add candidate modal, stage transitions, delete candidate, job postings & applicant notes APIs.

### Module 13: Performance Management (Goals & OKRs)
- **Routes**: `/performance` (HR)
- **Pages**: `pages/HR/Performance.jsx`
- **Features**: Goal stats (`active`, `on_track`, `at_risk`, `completed`), goal cards with progress bar & assignee, create/update/delete goals, plus review cycle endpoints (`reviews`, `create_review`, `submit_review`).

### Module 14: IT Helpdesk
- **Routes**: `/helpdesk` (HR)
- **Pages**: `pages/HR/Helpdesk.jsx`
- **Features**: Ticket stats (`open`, `in_progress`, `urgent`, `resolved`, avg resolution hours), filterable support queue, create ticket, status updates, comments API.

### Module 15: HR Letter Studio
- **Routes**: `/letters` (HR only)
- **Pages**: `pages/HR/LetterStudio.jsx`
- **Features**: Live document drafting and browser print/PDF export for **Offer Letter**, **Experience Letter**, and **Termination Letter** (with mandatory review checkbox) prefilled from employee records.

### Module 16: Notifications & Audio/Speech Alerts
- **Components**: `Layout.jsx`, `NotificationSettingsModal.jsx`, `notificationService.js`, `audioHelper.js`, `speechHelper.js`
- **Features**: Cursor-based event polling (`?summary=1&after=`), Web Audio synthesized/chime alerts, Web Speech API voice announcements with per-user voice/volume settings, native OS notifications, unread badges (total, leave, WFH), mark read / mark viewed / dismiss / clear all / purge.

### Module 17: Background Maintenance & Queue Jobs
- **Scripts**: `scripts/attendance-cron.php`, `scripts/queue-worker.php`
- **Features**: Periodic `markMissedAttendanceAbsent()` and `closeAllOpenSessions()` (21:30 IST cutoff) across all active tenants; background `jobs` processing.
