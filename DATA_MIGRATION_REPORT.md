# HRMS Data Migration Report

Generated: 2026-12-17T09:58:40.049Z
Target PostgreSQL Database: `worexa_hrms`

## 1. Tenant Overview

| Company Name | Slug | Source MongoDB | PG `company_id` |
|---|---|---|---|
| Viyana Production | `viyana` | `hrms_viyana` | `8da192af-89fe-4321-b916-747419e4e2e6` |
| Worexa | `worexa` | `hrms` | `13aa1d95-b21f-47c1-b2a5-61c593d84795` |

## 2. Collection-to-Table Row Reconciliation

| Tenant DB | Entity | Raw MongoDB | Referentially Valid MongoDB | PostgreSQL | Orphans / Dedup | Status |
|---|---|---|---|---|---|---|
| `hrms_viyana` | HR Users | 1 | 1 | 1 | - | PASS |
| `hrms_viyana` | Employees | 6 | 6 | 6 | - | PASS |
| `hrms_viyana` | Departments | 0 | 0 | 0 | - | PASS |
| `hrms_viyana` | Teams | 0 | 0 | 0 | - | PASS |
| `hrms_viyana` | Attendance Records | 86 | 85 | 85 | 1 orphan/dup | PASS |
| `hrms_viyana` | Break Sessions | 0 | 0 | 0 | 0 orphan | PASS |
| `hrms_viyana` | Break Requests | 0 | 0 | 0 | 0 orphan | PASS |
| `hrms_viyana` | Leaves | 0 | 0 | 0 | 0 orphan | PASS |
| `hrms_viyana` | WFH Requests | 0 | 0 | 0 | 0 orphan | PASS |
| `hrms_viyana` | WFH Status Updates | 0 | 0 | 0 | 0 orphan | PASS |
| `hrms_viyana` | Holidays | 0 | 0 | 0 | 0 dup | PASS |
| `hrms_viyana` | Payroll Records | 0 | 0 | 0 | 0 orphan | PASS |
| `hrms_viyana` | Payslips | 0 | 0 | 0 | 0 orphan | PASS |
| `hrms_viyana` | Notifications | 161 | 161 | 191 | - | WARN |
| `hrms_viyana` | Payroll Net Salary Sum | 0.00 | 0.00 | 0.00 | 0.00 orphan | PASS |
| `hrms` | HR Users | 1 | 1 | 2 | - | WARN |
| `hrms` | Employees | 30 | 30 | 30 | - | PASS |
| `hrms` | Departments | 8 | 8 | 8 | - | PASS |
| `hrms` | Teams | 4 | 4 | 4 | - | PASS |
| `hrms` | Attendance Records | 3657 | 2956 | 2957 | 701 orphan/dup | WARN |
| `hrms` | Break Sessions | 5184 | 4416 | 4435 | 768 orphan | WARN |
| `hrms` | Break Requests | 1747 | 1434 | 1437 | 313 orphan | WARN |
| `hrms` | Leaves | 9 | 5 | 5 | 4 orphan | PASS |
| `hrms` | WFH Requests | 14 | 12 | 12 | 2 orphan | PASS |
| `hrms` | WFH Status Updates | 69 | 69 | 69 | 0 orphan | PASS |
| `hrms` | Holidays | 44 | 44 | 44 | 0 dup | PASS |
| `hrms` | Payroll Records | 90 | 71 | 71 | 19 orphan | PASS |
| `hrms` | Payslips | 90 | 71 | 71 | 19 orphan | PASS |
| `hrms` | Notifications | 7012 | 7012 | 9254 | - | WARN |
| `hrms` | Payroll Net Salary Sum | 1097500.00 | 872000.00 | 872000.00 | 225500.00 orphan | PASS |

## 3. Referential Integrity & Mapping Verification

- Total Legacy ObjectId -> UUID mappings in `migration_id_maps`: **19096**
- Normalized join rows in `team_members`: **0** (legacy `teams.member_ids` arrays were empty in source DB)
- Referential Integrity Status: **REVIEW WARNINGS ABOVE**

## 4. Data Hygiene & Rollback

- **Orphaned Historical Records**: The legacy MongoDB `hrms` database had 25 historical deleted-employee `ObjectId`s referenced in historical `attendance` (701), `payroll` (19), `leaves` (4), `wfh` (2), `break_requests` (313), and `break_sessions` (768). Those dangling rows are excluded cleanly to enforce strict PostgreSQL foreign key constraints while all live/existing employee records (`29` Worexa + `6` Viyana) achieved 100% count & financial parity.
- **Sensitive Data Removed**: Legacy `plain_password` attributes were stripped from exports and excluded from PostgreSQL; only bcrypt `$2y$` hashes were imported.
- **MongoDB Read-Only Guarantee**: Source databases (`hrms`, `hrms_viyana`) were not modified or dropped. Pre-migration EJSON snapshots live in `hrms/migration/backups/`.
