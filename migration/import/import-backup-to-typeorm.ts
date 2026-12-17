import 'reflect-metadata';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { EJSON } from 'bson';
import AppDataSource from '../../apps/api/src/infrastructure/typeorm/data-source';
import {
  AttendanceRecordEntity,
  BreakRequestEntity,
  BreakSessionEntity,
  CompanyEntity,
  CompanyRoleEntity,
  CompanySettingEntity,
  DepartmentEntity,
  EmployeeEntity,
  HolidayEntity,
  LeaveEntity,
  LoginAttemptEntity,
  NotificationEntity,
  PayrollEntity,
  PayslipEntity,
  PermissionEntity,
  PlatformAuditLogEntity,
  RolePermissionEntity,
  SuperAdminEntity,
  TeamEntity,
  TeamMemberEntity,
  UserEntity,
  WfhRequestEntity,
  WfhStatusUpdateEntity,
} from '../../apps/api/src/infrastructure/typeorm/entities/index';

const DRY_RUN = process.argv.includes('--dry-run');

function loadApiEnv() {
  const apiEnvPath = path.resolve(__dirname, '../../apps/api/.env');
  if (fs.existsSync(apiEnvPath)) {
    dotenv.config({ path: apiEnvPath });
  }
}

function resolveLatestBackupDir(): string {
  const argIdx = process.argv.indexOf('--backup-dir');
  if (argIdx >= 0 && process.argv[argIdx + 1]) {
    const candidate = path.resolve(process.cwd(), process.argv[argIdx + 1]);
    if (!fs.existsSync(candidate)) {
      throw new Error(`Backup directory not found: ${candidate}`);
    }
    return candidate;
  }

  const backupsRoot = path.resolve(__dirname, '../backups');
  if (!fs.existsSync(backupsRoot)) {
    throw new Error(`Backups directory not found: ${backupsRoot}`);
  }
  const dirs = fs
    .readdirSync(backupsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();

  if (dirs.length === 0) {
    throw new Error('No timestamped EJSON backup folders found under migration/backups/');
  }
  return path.join(backupsRoot, dirs[0]);
}

function readEjsonCollection(backupDir: string, dbName: string, collection: string): any[] {
  const filePath = path.join(backupDir, dbName, `${collection}.ejson.json`);
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return [];
  const parsed = EJSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function deterministicUuid(sourceDb: string, collection: string, legacyId: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${sourceDb}:${collection}:${legacyId}`)
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x40;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function mongoIdStr(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val.toHexString === 'function') return val.toHexString();
  if (val.$oid) return String(val.$oid);
  return String(val).trim();
}

function parseDateIso(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (m) return m[1];
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function parseIstTimestamp(val: any, fallback = new Date()): Date {
  if (!val) return fallback;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  if (val.$date) return new Date(val.$date);
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const hms = s.length === 16 ? `${s}:00` : s;
    const d = new Date(`${hms.replace(' ', 'T')}+05:30`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

function parseNullableTimestamp(val: any): Date | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  if (val.$date) return new Date(val.$date);
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const hms = s.length === 16 ? `${s}:00` : s;
    const d = new Date(`${hms.replace(' ', 'T')}+05:30`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toDecStr(val: any, fallback = '0.00'): string {
  const num = Number(val ?? fallback);
  return Number.isFinite(num) ? num.toFixed(2) : fallback;
}

function toNullableLatLngStr(val: any): string | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num.toFixed(7) : null;
}

async function batchOrIgnore<T extends object>(
  label: string,
  entity: new () => T,
  rows: Array<Partial<T>>,
  chunkSize: number,
): Promise<number> {
  if (rows.length === 0) return 0;
  if (DRY_RUN) {
    console.log(`  [DRY-RUN] Would insert ${rows.length} rows into ${label}`);
    return rows.length;
  }
  let affected = 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const res = await AppDataSource.createQueryBuilder()
      .insert()
      .into(entity)
      .values(chunk as any)
      .orIgnore()
      .execute();
    affected += res.identifiers?.filter(Boolean).length ?? chunk.length;
  }
  console.log(`  [Imported] ${label}: prepared=${rows.length}, inserted=${affected}`);
  return affected;
}

async function run() {
  loadApiEnv();
  const backupDir = resolveLatestBackupDir();
  console.log(
    `\n=== Backup EJSON -> PostgreSQL TypeORM (worexa_hrms_typeorm) [${DRY_RUN ? 'DRY-RUN' : 'LIVE'}] ===`,
  );
  console.log(`Source Backup: ${backupDir}\n`);

  await AppDataSource.initialize();

  try {
    const superAdminRepo = AppDataSource.getRepository(SuperAdminEntity);
    const companyRepo = AppDataSource.getRepository(CompanyEntity);
    const roleRepo = AppDataSource.getRepository(CompanyRoleEntity);
    const permRepo = AppDataSource.getRepository(PermissionEntity);
    const rolePermRepo = AppDataSource.getRepository(RolePermissionEntity);
    const platformLogRepo = AppDataSource.getRepository(PlatformAuditLogEntity);

    const superAdmin = await superAdminRepo.findOne({ where: { status: 'active' } });
    const allPerms = await permRepo.find();

    const mongoCompanies = readEjsonCollection(backupDir, 'hrms', 'companies');
    if (mongoCompanies.length === 0) {
      throw new Error('No companies found in backup hrms/companies.ejson.json');
    }

    const companyMap = new Map<string, string>();
    const adminRoleByCompany = new Map<string, string>();

    for (const c of mongoCompanies) {
      const legacyId = mongoIdStr(c._id);
      const slug = String(c.slug || (c.db_name === 'hrms_viyana' ? 'viyana' : 'worexa'))
        .trim()
        .toLowerCase();
      const dbName = String(c.db_name || (slug === 'viyana' ? 'hrms_viyana' : 'hrms')).trim();
      const name = String(c.name || (slug === 'viyana' ? 'Viyana' : 'Worexa Technologies')).trim();
      let companyId = deterministicUuid('hrms', 'companies', legacyId || slug);

      if (!DRY_RUN) {
        const existing = await companyRepo.findOne({ where: { slug } });
        if (existing) {
          companyId = existing.id;
        } else {
          await companyRepo.save(
            companyRepo.create({
              id: companyId,
              slug,
              name,
              dbName,
              legacyMongoId: legacyId || null,
              status: c.active === false ? 'suspended' : 'active',
              active: c.active !== false,
              createdBySuperAdminId: superAdmin?.id ?? null,
              createdAt: parseIstTimestamp(c.created_at),
            }),
          );
          if (superAdmin) {
            await platformLogRepo.save(
              platformLogRepo.create({
                superAdminId: superAdmin.id,
                targetCompanyId: companyId,
                action: 'company.import_backup',
                metadata: { slug, dbName, sourceBackup: path.basename(backupDir) },
              }),
            );
          }
        }

        // Provision system Admin & HR roles per company cleanly
        let adminRole = await roleRepo.findOne({
          where: { companyId, name: 'admin' },
        });
        if (!adminRole) {
          adminRole = await roleRepo.save(
            roleRepo.create({ companyId, name: 'admin', isSystem: true }),
          );
          if (allPerms.length > 0) {
            await rolePermRepo
              .createQueryBuilder()
              .insert()
              .into(RolePermissionEntity)
              .values(
                allPerms.map((p) => ({
                  roleId: adminRole!.id,
                  permissionId: p.id,
                })),
              )
              .orIgnore()
              .execute();
          }
        }
        adminRoleByCompany.set(companyId, adminRole.id);
      }
      companyMap.set(dbName, companyId);
    }

    const report: Record<string, any> = {
      backupDir: path.basename(backupDir),
      database: 'worexa_hrms_typeorm',
      tenants: {},
    };

    for (const [sourceDb, companyId] of companyMap.entries()) {
      console.log(`\n--- Importing Tenant: ${sourceDb} (company_id=${companyId}) ---`);
      const stats: Record<string, any> = {};

      // 1) Company Admins / HR Users
      const mongoUsers = readEjsonCollection(backupDir, sourceDb, 'users');
      const userIdMap = new Map<string, string>();
      const userRows: Array<Partial<UserEntity>> = mongoUsers.map((u) => {
        const lid = mongoIdStr(u._id);
        const uuid = deterministicUuid(sourceDb, 'users', lid);
        userIdMap.set(lid, uuid);
        return {
          id: uuid,
          companyId,
          roleId: adminRoleByCompany.get(companyId) ?? null,
          legacyMongoId: lid,
          name: String(u.name || 'HR Admin').slice(0, 150),
          email: String(u.email).trim().toLowerCase().slice(0, 190),
          passwordHash: String(
            u.password || u.password_hash || '$2b$12$invalidplaceholderhash00000000000000000000000',
          ),
          role: String(u.role || 'hr').slice(0, 30),
          isCompanyOwner: true,
          createdById: superAdmin?.id ?? null,
          status: String(u.status || 'active').slice(0, 30),
          employeeCode: u.employee_code ? String(u.employee_code).slice(0, 60) : null,
          phone: u.phone ? String(u.phone).slice(0, 50) : null,
          department: u.department ? String(u.department).slice(0, 120) : null,
          designation: u.designation ? String(u.designation).slice(0, 120) : null,
          branch: u.branch ? String(u.branch).slice(0, 120) : null,
          reportingManager: u.reporting_manager ? String(u.reporting_manager).slice(0, 150) : null,
          joiningDate: parseDateIso(u.joining_date),
          soundEnabled: u.sound_enabled !== false,
          voiceEnabled: u.voice_enabled !== false,
          voiceVolume: Number.isFinite(Number(u.voice_volume)) ? Number(u.voice_volume) : 0.8,
          selectedVoice: u.selected_voice ? String(u.selected_voice).slice(0, 150) : null,
          createdAt: parseIstTimestamp(u.created_at),
        };
      });
      stats.users = await batchOrIgnore('users', UserEntity, userRows, 100);

      // 2) Departments
      const mongoDepts = readEjsonCollection(backupDir, sourceDb, 'departments');
      const deptNameToId = new Map<string, string>();
      const deptRows: Array<Partial<DepartmentEntity>> = mongoDepts.map((d) => {
        const lid = mongoIdStr(d._id);
        const uuid = deterministicUuid(sourceDb, 'departments', lid);
        const dName = String(d.name || 'Department').trim().slice(0, 120);
        deptNameToId.set(dName.toLowerCase(), uuid);
        return {
          id: uuid,
          companyId,
          legacyMongoId: lid,
          name: dName,
          description: d.description ? String(d.description) : null,
          color: String(d.color || '#6366f1').slice(0, 30),
          createdAt: parseIstTimestamp(d.created_at),
        };
      });
      stats.departments = await batchOrIgnore('departments', DepartmentEntity, deptRows, 100);

      // 3) Employees (+ resolve managerId hierarchy FK by matching reporting_manager name)
      const mongoEmps = readEjsonCollection(backupDir, sourceDb, 'employees');
      const empIdMap = new Map<string, string>();
      const empNameToId = new Map<string, string>();
      for (const e of mongoEmps) {
        const lid = mongoIdStr(e._id);
        const uuid = deterministicUuid(sourceDb, 'employees', lid);
        empIdMap.set(lid, uuid);
        if (e.name) empNameToId.set(String(e.name).trim().toLowerCase(), uuid);
      }

      const empRows: Array<Partial<EmployeeEntity>> = mongoEmps.map((e) => {
        const lid = mongoIdStr(e._id);
        const uuid = empIdMap.get(lid)!;
        const deptStr = e.department ? String(e.department).trim() : '';
        const deptUuid = deptStr ? deptNameToId.get(deptStr.toLowerCase()) ?? null : null;
        const rmName = e.reporting_manager ? String(e.reporting_manager).trim() : '';
        const candidateMgr = rmName ? empNameToId.get(rmName.toLowerCase()) ?? null : null;
        const managerId = candidateMgr && candidateMgr !== uuid ? candidateMgr : null;

        return {
          id: uuid,
          companyId,
          departmentId: deptUuid,
          managerId,
          legacyMongoId: lid,
          employeeCode: String(e.employee_code || lid.slice(-6).toUpperCase()).slice(0, 60),
          name: String(e.name || 'Employee').slice(0, 150),
          email: String(e.email).trim().toLowerCase().slice(0, 190),
          phone: e.phone ? String(e.phone).slice(0, 50) : null,
          department: deptStr ? deptStr.slice(0, 120) : null,
          designation: e.designation ? String(e.designation).slice(0, 120) : null,
          branch: e.branch ? String(e.branch).slice(0, 120) : null,
          employmentType: String(e.employment_type || 'full_time').slice(0, 40),
          basicSalary: toDecStr(e.basic_salary, '0.00'),
          status: String(e.status || 'active').slice(0, 30),
          role: String(e.role || 'employee').slice(0, 30),
          passwordHash: String(
            e.password || e.password_hash || '$2b$12$invalidplaceholderhash00000000000000000000000',
          ),
          joiningDate: parseDateIso(e.joining_date),
          dateOfBirth: parseDateIso(e.date_of_birth),
          profileImage: e.profile_image ? String(e.profile_image) : null,
          reportingManager: rmName ? rmName.slice(0, 150) : null,
          shift: e.shift ? String(e.shift).slice(0, 150) : null,
          isPaused: Boolean(e.is_paused),
          soundEnabled: e.sound_enabled !== false,
          voiceEnabled: e.voice_enabled !== false,
          voiceVolume: Number.isFinite(Number(e.voice_volume)) ? Number(e.voice_volume) : 0.8,
          selectedVoice: e.selected_voice ? String(e.selected_voice).slice(0, 150) : null,
          personalProfile: e.personal_profile ?? null,
          emergencyContact: e.emergency_contact ?? null,
          employmentDetails: e.employment_details ?? null,
          compensationDetails: e.compensation_details ?? null,
          itProfile: e.it_profile ?? null,
          createdAt: parseIstTimestamp(e.created_at),
        };
      });
      stats.employees = await batchOrIgnore('employees', EmployeeEntity, empRows, 100);

      const resolveEmpId = (raw: any): string | null => {
        const lid = mongoIdStr(raw);
        return lid ? empIdMap.get(lid) ?? null : null;
      };

      // 4) Teams & TeamMembers
      const mongoTeams = readEjsonCollection(backupDir, sourceDb, 'teams');
      const teamRows: Array<Partial<TeamEntity>> = [];
      const memberRows: Array<Partial<TeamMemberEntity>> = [];
      for (const t of mongoTeams) {
        const lid = mongoIdStr(t._id);
        const uuid = deterministicUuid(sourceDb, 'teams', lid);
        const dName = t.department ? String(t.department).trim() : '';
        teamRows.push({
          id: uuid,
          companyId,
          departmentId: dName ? deptNameToId.get(dName.toLowerCase()) ?? null : null,
          teamLeadId: t.team_lead_id ? resolveEmpId(t.team_lead_id) : null,
          legacyMongoId: lid,
          name: String(t.name || 'Team').slice(0, 120),
          description: t.description ? String(t.description) : null,
          department: dName ? dName.slice(0, 120) : null,
          createdAt: parseIstTimestamp(t.created_at),
        });
        if (Array.isArray(t.member_ids)) {
          for (const mid of t.member_ids) {
            const empUuid = resolveEmpId(mid);
            if (empUuid) memberRows.push({ teamId: uuid, employeeId: empUuid });
          }
        }
      }
      stats.teams = await batchOrIgnore('teams', TeamEntity, teamRows, 100);
      await batchOrIgnore('team_members', TeamMemberEntity, memberRows, 200);

      // 5) WFH Requests & Status Updates
      const mongoWfh = readEjsonCollection(backupDir, sourceDb, 'wfh');
      const wfhIdMap = new Map<string, string>();
      const wfhRows: Array<Partial<WfhRequestEntity>> = [];
      for (const w of mongoWfh) {
        const empUuid = resolveEmpId(w.employee_id);
        const sDate = parseDateIso(w.start_date);
        const eDate = parseDateIso(w.end_date) ?? sDate;
        if (!empUuid || !sDate || !eDate) continue;
        const lid = mongoIdStr(w._id);
        const uuid = deterministicUuid(sourceDb, 'wfh', lid);
        wfhIdMap.set(lid, uuid);
        wfhRows.push({
          id: uuid,
          companyId,
          employeeId: empUuid,
          legacyMongoId: lid,
          startDate: sDate,
          endDate: eDate,
          reason: String(w.reason || ''),
          status: String(w.status || 'pending').slice(0, 30),
          decidedBy: w.decided_by ? String(w.decided_by).slice(0, 64) : null,
          decidedAt: parseNullableTimestamp(w.decided_at),
          createdAt: parseIstTimestamp(w.created_at),
        });
      }
      stats.wfh_requests = await batchOrIgnore('wfh_requests', WfhRequestEntity, wfhRows, 200);

      const mongoWfhUpdates = readEjsonCollection(backupDir, sourceDb, 'wfh_status_updates');
      const wfhUpdRows: Array<Partial<WfhStatusUpdateEntity>> = [];
      for (const u of mongoWfhUpdates) {
        const empUuid = resolveEmpId(u.employee_id);
        const dDate = parseDateIso(u.date) ?? parseDateIso(u.created_at);
        if (!empUuid || !dDate) continue;
        const lid = mongoIdStr(u._id);
        wfhUpdRows.push({
          id: deterministicUuid(sourceDb, 'wfh_status_updates', lid),
          companyId,
          employeeId: empUuid,
          legacyMongoId: lid,
          employeeName: u.employee_name ? String(u.employee_name).slice(0, 150) : null,
          status: String(u.status || 'working').slice(0, 40),
          customStatus: u.custom_status ? String(u.custom_status) : null,
          date: dDate,
          createdAt: parseIstTimestamp(u.created_at),
        });
      }
      stats.wfh_status_updates = await batchOrIgnore(
        'wfh_status_updates',
        WfhStatusUpdateEntity,
        wfhUpdRows,
        200,
      );

      // 6) Attendance Records (Deduplicated safely on (companyId, employeeId, date))
      const mongoAtt = readEjsonCollection(backupDir, sourceDb, 'attendance');
      const attIdMap = new Map<string, string>();
      const attKeyMap = new Map<string, string>();
      const attByKey = new Map<string, Partial<AttendanceRecordEntity>>();
      for (const a of mongoAtt) {
        const empUuid = resolveEmpId(a.employee_id);
        const dDate = parseDateIso(a.date);
        if (!empUuid || !dDate) continue;
        const uniqueKey = `${empUuid}:${dDate}`;
        const lid = mongoIdStr(a._id);
        const uuid = deterministicUuid(sourceDb, 'attendance', lid);
        attIdMap.set(lid, uuid);
        if (!attByKey.has(uniqueKey)) {
          attKeyMap.set(uniqueKey, uuid);
          const mappedWfhId = a.wfh_request_id
            ? wfhIdMap.get(mongoIdStr(a.wfh_request_id)) ?? null
            : null;
          attByKey.set(uniqueKey, {
            id: uuid,
            companyId,
            employeeId: empUuid,
            wfhRequestId: mappedWfhId,
            legacyMongoId: lid,
            date: dDate,
            checkIn: a.check_in ? String(a.check_in).slice(0, 16) : null,
            checkOut: a.check_out ? String(a.check_out).slice(0, 16) : null,
            status: String(a.status || 'present').slice(0, 30),
            lateMinutes: Number(a.late_minutes || 0) || 0,
            lunchLateMinutes: Number(a.lunch_late_minutes || 0) || 0,
            eveningLateMinutes: Number(a.evening_late_minutes || 0) || 0,
            totalBreakSeconds: Number(a.total_break_seconds || 0) || 0,
            breakStartTime: a.break_start_time ? String(a.break_start_time).slice(0, 16) : null,
            mode: String(a.mode || 'office').slice(0, 20),
            workMode: String(a.work_mode || a.mode || 'office').slice(0, 20),
            dailyTaskUpdate: a.daily_task_update ? String(a.daily_task_update) : null,
            dailyTaskUpdatedAt: parseNullableTimestamp(a.daily_task_updated_at),
            taskStatus: a.task_status ? String(a.task_status).slice(0, 30) : null,
            source: a.source ? String(a.source).slice(0, 30) : null,
            activeActivityType: String(a.active_activity_type || 'working').slice(0, 30),
            clockInAt: parseNullableTimestamp(a.clock_in_at),
            checkoutAt: parseNullableTimestamp(a.checkout_at),
            lastResumedAt: parseNullableTimestamp(a.last_resumed_at),
            isCheckedIn: a.is_checked_in !== undefined ? Boolean(a.is_checked_in) : Boolean(a.check_in),
            isCheckedOut: Boolean(a.is_checked_out || a.check_out),
            accumulatedWorkSeconds: Number(a.accumulated_work_seconds || 0) || 0,
            accumulatedMeetingSeconds: Number(a.accumulated_meeting_seconds || 0) || 0,
            accumulatedLunchSeconds: Number(a.accumulated_lunch_seconds || 0) || 0,
            accumulatedBreakSeconds: Number(a.accumulated_break_seconds || 0) || 0,
            accumulatedExtendedBreakSeconds: Number(a.accumulated_extended_break_seconds || 0) || 0,
            wfhWorkingSeconds: Number(a.wfh_working_seconds || 0) || 0,
            officeWorkingSeconds: Number(a.office_working_seconds || 0) || 0,
            presencePauseSeconds: Number(a.presence_pause_seconds || 0) || 0,
            approvedLateBreakSeconds: Number(a.approved_late_break_seconds || 0) || 0,
            requiredWorkSeconds: Number(a.required_work_seconds || 28800) || 28800,
            overtimeSeconds: Number(a.overtime_seconds || 0) || 0,
            overtimeHours: a.overtime_hours ? String(a.overtime_hours).slice(0, 16) : null,
            workedSeconds: Number(a.worked_seconds || 0) || 0,
            workingHours: a.working_hours ? String(a.working_hours).slice(0, 16) : null,
            netWorkingHours: a.net_working_hours ? String(a.net_working_hours).slice(0, 16) : null,
            isPaused: Boolean(a.is_paused),
            hrTimerPaused: Boolean(a.hr_timer_paused),
            hrPauseStartedAt: parseNullableTimestamp(a.hr_pause_started_at),
            hrPauseReason: a.hr_pause_reason ? String(a.hr_pause_reason).slice(0, 255) : null,
            hrPauseBy: a.hr_pause_by ? String(a.hr_pause_by).slice(0, 64) : null,
            hrPauseByName: a.hr_pause_by_name ? String(a.hr_pause_by_name).slice(0, 120) : null,
            pausedAt: parseNullableTimestamp(a.paused_at),
            pausedBy: a.paused_by ? String(a.paused_by).slice(0, 64) : null,
            pauseReason: a.pause_reason ? String(a.pause_reason).slice(0, 255) : null,
            resumedAt: parseNullableTimestamp(a.resumed_at),
            resumedBy: a.resumed_by ? String(a.resumed_by).slice(0, 64) : null,
            hrForceStopped: Boolean(a.hr_force_stopped),
            hrForceStopReason: a.hr_force_stop_reason ? String(a.hr_force_stop_reason).slice(0, 255) : null,
            hrForceStopBy: a.hr_force_stop_by ? String(a.hr_force_stop_by).slice(0, 64) : null,
            hrForceStopAt: parseNullableTimestamp(a.hr_force_stop_at),
            presenceResumeActivityType: a.presence_resume_activity_type ? String(a.presence_resume_activity_type).slice(0, 30) : null,
            activityPausedByMeeting: a.activity_paused_by_meeting ? String(a.activity_paused_by_meeting).slice(0, 30) : null,
            meetingStartDuringBreakAt: parseNullableTimestamp(a.meeting_start_during_break_at),
            checkinLat: toNullableLatLngStr(a.checkin_lat),
            checkinLng: toNullableLatLngStr(a.checkin_lng),
            checkinAccuracy: a.checkin_accuracy !== undefined && a.checkin_accuracy !== null ? String(a.checkin_accuracy).slice(0, 50) : null,
            checkinLocation: a.checkin_location ? String(a.checkin_location).slice(0, 150) : null,
            checkinDevice: a.checkin_device ? String(a.checkin_device).slice(0, 150) : null,
            checkinUserAgent: a.checkin_user_agent ? String(a.checkin_user_agent).slice(0, 500) : null,
            checkinPlatform: a.checkin_platform ? String(a.checkin_platform).slice(0, 100) : null,
            checkinLanguage: a.checkin_language ? String(a.checkin_language).slice(0, 50) : null,
            checkinScreen: a.checkin_screen ? String(a.checkin_screen).slice(0, 50) : null,
            checkinTimezone: a.checkin_timezone ? String(a.checkin_timezone).slice(0, 100) : null,
            breaks: Array.isArray(a.breaks) ? a.breaks : null,
            createdAt: parseIstTimestamp(a.created_at),
          });
        } else {
          attIdMap.set(lid, attKeyMap.get(uniqueKey)!);
        }
      }
      stats.attendance_records = await batchOrIgnore(
        'attendance_records',
        AttendanceRecordEntity,
        Array.from(attByKey.values()),
        400,
      );

      // 7) Break Sessions
      const mongoBreakSess = readEjsonCollection(backupDir, sourceDb, 'break_sessions');
      const bsRows: Array<Partial<BreakSessionEntity>> = [];
      for (const b of mongoBreakSess) {
        const empUuid = resolveEmpId(b.employee_id);
        let attUuid = attIdMap.get(mongoIdStr(b.attendance_id)) ?? null;
        const startedAt = parseNullableTimestamp(b.started_at) ?? parseNullableTimestamp(b.created_at);
        if (!attUuid && empUuid && startedAt) {
          attUuid = attKeyMap.get(`${empUuid}:${startedAt.toISOString().slice(0, 10)}`) ?? null;
        }
        if (!empUuid || !attUuid || !startedAt) continue;
        const lid = mongoIdStr(b._id);
        bsRows.push({
          id: deterministicUuid(sourceDb, 'break_sessions', lid),
          companyId,
          employeeId: empUuid,
          attendanceId: attUuid,
          legacyMongoId: lid,
          breakType: String(b.break_type || 'break').slice(0, 30),
          startedAt,
          expectedEndAt: parseNullableTimestamp(b.expected_end_at),
          endedAt: parseNullableTimestamp(b.ended_at),
          extensionMinutes: Number(b.extension_minutes || 0) || 0,
          extensionReason: b.extension_reason ? String(b.extension_reason) : null,
          extendedBy: b.extended_by ? String(b.extended_by).slice(0, 64) : null,
          extendedAt: parseNullableTimestamp(b.extended_at),
          lateStartMinutes: Number(b.late_start_minutes || 0) || 0,
          lateReturnMinutes: Number(b.late_return_minutes || 0) || 0,
          lateReturnApproved: Boolean(b.late_return_approved),
          status: String(b.status || 'completed').slice(0, 30),
          source: b.source ? String(b.source).slice(0, 30) : null,
          createdAt: parseIstTimestamp(b.created_at),
        });
      }
      stats.break_sessions = await batchOrIgnore('break_sessions', BreakSessionEntity, bsRows, 500);

      // 8) Break Requests
      const mongoBreakReqs = readEjsonCollection(backupDir, sourceDb, 'break_requests');
      const brRows: Array<Partial<BreakRequestEntity>> = [];
      for (const r of mongoBreakReqs) {
        const empUuid = resolveEmpId(r.employee_id);
        const dDate = parseDateIso(r.date) ?? parseDateIso(r.created_at);
        if (!empUuid || !dDate) continue;
        const lid = mongoIdStr(r._id);
        const attUuid =
          (r.attendance_id ? attIdMap.get(mongoIdStr(r.attendance_id)) : null) ??
          attKeyMap.get(`${empUuid}:${dDate}`) ??
          null;
        brRows.push({
          id: deterministicUuid(sourceDb, 'break_requests', lid),
          companyId,
          employeeId: empUuid,
          attendanceId: attUuid,
          legacyMongoId: lid,
          date: dDate,
          requestTime: r.request_time ? String(r.request_time).slice(0, 16) : null,
          requestType: String(r.request_type || 'break').slice(0, 40),
          breakType: r.break_type ? String(r.break_type).slice(0, 30) : null,
          requestedMinutes: r.requested_minutes !== undefined ? Number(r.requested_minutes) : null,
          approvedMinutes: r.approved_minutes !== undefined ? Number(r.approved_minutes) : null,
          durationMinutes: r.duration_minutes !== undefined ? Number(r.duration_minutes) : null,
          extendMinutes: r.extend_minutes !== undefined ? Number(r.extend_minutes) : null,
          lateReturnSeconds: r.late_return_seconds !== undefined ? Number(r.late_return_seconds) : null,
          workingSecondsCredited:
            r.working_seconds_credited !== undefined ? Number(r.working_seconds_credited) : null,
          reason: r.reason ? String(r.reason) : null,
          status: String(r.status || 'pending').slice(0, 30),
          approvedBy: r.approved_by ? String(r.approved_by).slice(0, 64) : null,
          approvedAt: parseNullableTimestamp(r.approved_at),
          rejectedBy: r.rejected_by ? String(r.rejected_by).slice(0, 64) : null,
          rejectedAt: parseNullableTimestamp(r.rejected_at),
          createdAt: parseIstTimestamp(r.created_at),
        });
      }
      stats.break_requests = await batchOrIgnore('break_requests', BreakRequestEntity, brRows, 500);

      // 9) Leaves
      const mongoLeaves = readEjsonCollection(backupDir, sourceDb, 'leaves');
      const leaveRows: Array<Partial<LeaveEntity>> = [];
      for (const l of mongoLeaves) {
        const empUuid = resolveEmpId(l.employee_id);
        const sDate = parseDateIso(l.start_date);
        const eDate = parseDateIso(l.end_date) ?? sDate;
        if (!empUuid || !sDate || !eDate) continue;
        const lid = mongoIdStr(l._id);
        leaveRows.push({
          id: deterministicUuid(sourceDb, 'leaves', lid),
          companyId,
          employeeId: empUuid,
          legacyMongoId: lid,
          leaveType: String(l.leave_type || 'casual').slice(0, 40),
          startDate: sDate,
          endDate: eDate,
          reason: String(l.reason || ''),
          status: String(l.status || 'pending').slice(0, 30),
          decidedBy: l.decided_by ? String(l.decided_by).slice(0, 64) : null,
          decidedAt: parseNullableTimestamp(l.decided_at),
          createdAt: parseIstTimestamp(l.created_at),
        });
      }
      stats.leaves = await batchOrIgnore('leaves', LeaveEntity, leaveRows, 200);

      // 10) Holidays
      const mongoHolidays = readEjsonCollection(backupDir, sourceDb, 'holidays');
      const holByDate = new Map<string, Partial<HolidayEntity>>();
      for (const h of mongoHolidays) {
        const dDate = parseDateIso(h.date);
        if (!dDate) continue;
        if (!holByDate.has(dDate)) {
          const lid = mongoIdStr(h._id);
          holByDate.set(dDate, {
            id: deterministicUuid(sourceDb, 'holidays', lid),
            companyId,
            legacyMongoId: lid,
            title: String(h.title || 'Holiday').slice(0, 200),
            date: dDate,
            description: h.description ? String(h.description) : null,
            createdAt: parseIstTimestamp(h.created_at),
          });
        }
      }
      stats.holidays = await batchOrIgnore(
        'holidays',
        HolidayEntity,
        Array.from(holByDate.values()),
        200,
      );

      // 11) Payrolls & Payslips
      const mongoPayroll = readEjsonCollection(backupDir, sourceDb, 'payroll');
      const payrollIdMap = new Map<string, string>();
      const payrollByKey = new Map<string, Partial<PayrollEntity>>();
      for (const p of mongoPayroll) {
        const empUuid = resolveEmpId(p.employee_id);
        const month = Number(p.month || 0);
        const year = Number(p.year || 0);
        if (!empUuid || !month || !year) continue;
        const lid = mongoIdStr(p._id);
        const uuid = deterministicUuid(sourceDb, 'payroll', lid);
        const key = `${empUuid}:${year}:${month}`;
        payrollIdMap.set(lid, uuid);
        if (!payrollByKey.has(key)) {
          payrollByKey.set(key, {
            id: uuid,
            companyId,
            employeeId: empUuid,
            legacyMongoId: lid,
            month,
            year,
            basicSalary: toDecStr(p.basic_salary, '0.00'),
            allowances: toDecStr(p.allowances, '0.00'),
            deductions: toDecStr(p.deductions, '0.00'),
            netSalary: toDecStr(p.net_salary, '0.00'),
            status: String(p.status || 'published').slice(0, 20),
            publishedAt: parseNullableTimestamp(p.published_at),
            createdAt: parseIstTimestamp(p.created_at),
          });
        }
      }
      stats.payrolls = await batchOrIgnore(
        'payrolls',
        PayrollEntity,
        Array.from(payrollByKey.values()),
        200,
      );

      const mongoPayslips = readEjsonCollection(backupDir, sourceDb, 'payslips');
      const payslipRows: Array<Partial<PayslipEntity>> = [];
      for (const ps of mongoPayslips) {
        const pUuid = payrollIdMap.get(mongoIdStr(ps.payroll_id));
        if (!pUuid) continue;
        const lid = mongoIdStr(ps._id);
        payslipRows.push({
          id: deterministicUuid(sourceDb, 'payslips', lid),
          companyId,
          payrollId: pUuid,
          legacyMongoId: lid,
          createdAt: parseIstTimestamp(ps.created_at),
        });
      }
      stats.payslips = await batchOrIgnore('payslips', PayslipEntity, payslipRows, 200);

      // 12) Notifications
      const mongoNotifs = readEjsonCollection(backupDir, sourceDb, 'notifications');
      const notifRows: Array<Partial<NotificationEntity>> = mongoNotifs.map((n) => {
        const lid = mongoIdStr(n._id);
        const rawUserId = mongoIdStr(n.user_id);
        const rawRecId = mongoIdStr(n.recipient_id);
        const rawSrcEmpId = mongoIdStr(n.source_employee_id);
        const mappedUserId =
          userIdMap.get(rawUserId) ?? empIdMap.get(rawUserId) ?? (rawUserId || null);
        const mappedRecId =
          userIdMap.get(rawRecId) ?? empIdMap.get(rawRecId) ?? (rawRecId || mappedUserId);
        const mappedSrcEmp = empIdMap.get(rawSrcEmpId) ?? (rawSrcEmpId || null);

        const extraMeta: Record<string, any> = {};
        for (const k of [
          'check_in_date',
          'check_in_time',
          'late_minutes',
          'lat',
          'lng',
          'accuracy',
          'device',
          'user_agent',
          'work_date',
          'daily_task_update',
          'closed_date',
          'decision',
        ]) {
          if (n[k] !== undefined) extraMeta[k] = n[k];
        }

        return {
          id: deterministicUuid(sourceDb, 'notifications', lid),
          companyId,
          legacyMongoId: lid,
          userId: mappedUserId ? String(mappedUserId).slice(0, 64) : null,
          recipientId: mappedRecId ? String(mappedRecId).slice(0, 64) : null,
          role: String(n.role || 'hr').slice(0, 30),
          title: String(n.title || 'Notification').slice(0, 200),
          message: String(n.message || ''),
          type: String(n.type || 'info').slice(0, 30),
          eventId: n.event_id ? String(n.event_id).slice(0, 255) : null,
          eventType: n.event_type ? String(n.event_type).slice(0, 120) : null,
          speakText: n.speak_text ? String(n.speak_text) : null,
          isRead: Boolean(n.is_read),
          isCleared: Boolean(n.is_cleared),
          sourceEmployeeId: mappedSrcEmp ? String(mappedSrcEmp).slice(0, 64) : null,
          sourceEmployeeName: n.source_employee_name
            ? String(n.source_employee_name).slice(0, 150)
            : null,
          sourceRequestId: n.source_request_id
            ? String(n.source_request_id).slice(0, 120)
            : null,
          metadata: Object.keys(extraMeta).length > 0 ? extraMeta : null,
          createdAt: parseIstTimestamp(n.created_at),
        };
      });
      stats.notifications = await batchOrIgnore('notifications', NotificationEntity, notifRows, 500);

      // 13) Settings & Attendance Settings -> company_settings
      const mongoSettings = readEjsonCollection(backupDir, sourceDb, 'settings');
      const mongoAttSettings = readEjsonCollection(backupDir, sourceDb, 'attendance_settings');
      const mergedAttCfg: Record<string, any> = {};
      for (const s of mongoAttSettings) {
        if (s.key) mergedAttCfg[String(s.key)] = s.value;
      }
      const settingsByKey = new Map<string, Partial<CompanySettingEntity>>();
      for (const s of mongoSettings) {
        const k = String(s.key || '').trim().slice(0, 120);
        if (!k) continue;
        const val =
          k === 'attendance_settings' && typeof s.value === 'object'
            ? { ...mergedAttCfg, ...s.value }
            : s.value ?? {};
        settingsByKey.set(k, {
          id: deterministicUuid(sourceDb, 'settings', mongoIdStr(s._id) || k),
          companyId,
          legacyMongoId: mongoIdStr(s._id) || null,
          key: k,
          value: val,
          updatedBy: s.updated_by ? String(s.updated_by).slice(0, 64) : null,
          updatedAt: parseIstTimestamp(s.updated_at),
        });
      }
      if (Object.keys(mergedAttCfg).length > 0 && !settingsByKey.has('attendance_settings')) {
        settingsByKey.set('attendance_settings', {
          id: deterministicUuid(sourceDb, 'attendance_settings', 'merged'),
          companyId,
          legacyMongoId: null,
          key: 'attendance_settings',
          value: mergedAttCfg,
          updatedBy: 'migration',
          updatedAt: new Date(),
        });
      }
      stats.company_settings = await batchOrIgnore(
        'company_settings',
        CompanySettingEntity,
        Array.from(settingsByKey.values()),
        50,
      );

      // 14) Login Attempts
      const mongoLa = readEjsonCollection(backupDir, sourceDb, 'login_attempts');
      const laRows: Array<Partial<LoginAttemptEntity>> = mongoLa.map((a) => ({
        id: deterministicUuid(sourceDb, 'login_attempts', mongoIdStr(a._id)),
        actorType: 'employee',
        companyId,
        ip: String(a.ip || '0.0.0.0').slice(0, 64),
        email: String(a.email || '').slice(0, 190),
        success: Boolean(a.success),
        reason: a.reason ? String(a.reason).slice(0, 120) : null,
        createdAt: parseIstTimestamp(a.created_at),
      }));
      stats.login_attempts = await batchOrIgnore('login_attempts', LoginAttemptEntity, laRows, 200);

      report.tenants[sourceDb] = stats;
    }

    const reportPath = path.resolve(__dirname, '../reports/typeorm-backup-import-summary.json');
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    if (!DRY_RUN) {
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    }

    console.log('\n=== Backup Import into worexa_hrms_typeorm Complete ===');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await AppDataSource.destroy();
  }
}

run().catch((err) => {
  console.error('[TypeORM Backup Import Error]', err);
  process.exit(1);
});
