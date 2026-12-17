import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';
import { PrismaClient, Prisma } from '@prisma/client';

const DRY_RUN = process.argv.includes('--dry-run');

function loadEnvConfig() {
  const apiEnvPath = path.resolve(__dirname, '../../apps/api/.env');
  if (fs.existsSync(apiEnvPath)) {
    dotenv.config({ path: apiEnvPath });
  }
  if (!process.env.MONGODB_URI) {
    const rootEnv = path.resolve(__dirname, '../../.env');
    if (fs.existsSync(rootEnv)) {
      const parsed = dotenv.parse(fs.readFileSync(rootEnv, 'utf8'));
      if (parsed.MONGODB_URI) process.env.MONGODB_URI = parsed.MONGODB_URI;
    }
  }
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL not set.');
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI not set.');
  }
}

/** Deterministic RFC-4122 v4-formatted UUID derived from (sourceDb, collection, legacyId). */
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

function parseDateOnly(val: any): Date | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return new Date(`${val.toISOString().slice(0, 10)}T00:00:00.000Z`);
  }
  const s = String(val).trim();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (m) return new Date(`${m[1]}T00:00:00.000Z`);
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return new Date(`${parsed.toISOString().slice(0, 10)}T00:00:00.000Z`);
  }
  return null;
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

function toDec(val: any, fallback = '0'): Prisma.Decimal {
  const num = Number(val ?? fallback);
  if (!Number.isFinite(num)) return new Prisma.Decimal(fallback);
  return new Prisma.Decimal(num.toFixed(2));
}

function toNullableLatLng(val: any): Prisma.Decimal | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return new Prisma.Decimal(num.toFixed(7));
}

async function batchInsert<T>(
  label: string,
  items: T[],
  chunkSize: number,
  executor: (chunk: T[]) => Promise<number>,
): Promise<number> {
  if (items.length === 0) return 0;
  if (DRY_RUN) {
    console.log(`  [DRY-RUN] Would migrate ${items.length} row(s) into ${label}`);
    return items.length;
  }
  let inserted = 0;
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    inserted += await executor(chunk);
  }
  console.log(`  [Migrated] ${label}: ${inserted} / ${items.length} row(s) processed.`);
  return inserted;
}

async function main() {
  loadEnvConfig();
  console.log(`\n=== HRMS MongoDB -> PostgreSQL Migration (${DRY_RUN ? 'DRY-RUN' : 'LIVE'}) ===\n`);

  const mongo = new MongoClient(process.env.MONGODB_URI!);
  const prisma = new PrismaClient();

  await mongo.connect();
  await prisma.$connect();

  const summary: Record<string, any> = {
    mode: DRY_RUN ? 'dry-run' : 'live',
    startedAt: new Date().toISOString(),
    tenants: {},
  };

  try {
    const masterDb = mongo.db('hrms');
    const mongoCompanies = await masterDb.collection('companies').find({}).toArray();

    if (mongoCompanies.length === 0) {
      throw new Error('No documents found in hrms.companies.');
    }

    // 1) Upsert Companies cleanly
    const companyMap = new Map<string, string>(); // dbName -> companyId
    const idMapRows: Array<{
      sourceDb: string;
      collectionName: string;
      legacyId: string;
      targetUuid: string;
    }> = [];

    for (const c of mongoCompanies) {
      const legacyId = mongoIdStr(c._id);
      const slug = String(c.slug || (c.db_name === 'hrms_viyana' ? 'viyana' : 'worexa')).trim().toLowerCase();
      const dbName = String(c.db_name || (slug === 'viyana' ? 'hrms_viyana' : 'hrms')).trim();
      const name = String(c.name || (slug === 'viyana' ? 'Viyana' : 'Worexa Technologies')).trim();
      const companyId = deterministicUuid('hrms', 'companies', legacyId || slug);

      companyMap.set(dbName, companyId);
      idMapRows.push({
        sourceDb: 'hrms',
        collectionName: 'companies',
        legacyId: legacyId || slug,
        targetUuid: companyId,
      });

      if (!DRY_RUN) {
        const existing = await prisma.company.findUnique({ where: { slug } });
        if (existing) {
          companyMap.set(dbName, existing.id);
          await prisma.company.update({
            where: { id: existing.id },
            data: {
              name,
              dbName,
              legacyMongoId: legacyId || null,
              active: c.active !== false,
            },
          });
        } else {
          await prisma.company.create({
            data: {
              id: companyId,
              slug,
              name,
              dbName,
              legacyMongoId: legacyId || null,
              active: c.active !== false,
              createdAt: parseIstTimestamp(c.created_at),
            },
          });
        }
      }
    }

    console.log('[Companies] Mapped tenants:', Array.from(companyMap.entries()));

    // Migrate each tenant DB sequentially while keeping isolated tenant UUIDs
    for (const [sourceDb, companyId] of companyMap.entries()) {
      console.log(`\n--- Migrating Tenant DB: ${sourceDb} -> company_id=${companyId} ---`);
      const db = mongo.db(sourceDb);
      const tenantStats: Record<string, { source: number; prepared: number; inserted: number; skipped?: number }> = {};

      // A) Users (HR accounts)
      const mongoUsers = await db.collection('users').find({}).toArray();
      const userIdMap = new Map<string, string>();
      const userRows: any[] = [];
      for (const u of mongoUsers) {
        const lid = mongoIdStr(u._id);
        const uuid = deterministicUuid(sourceDb, 'users', lid);
        userIdMap.set(lid, uuid);
        idMapRows.push({ sourceDb, collectionName: 'users', legacyId: lid, targetUuid: uuid });
        userRows.push({
          id: uuid,
          companyId,
          legacyMongoId: lid,
          name: String(u.name || 'HR Admin').slice(0, 150),
          email: String(u.email).trim().toLowerCase().slice(0, 190),
          role: String(u.role || 'hr').slice(0, 30),
          status: String(u.status || 'active').slice(0, 30),
          passwordHash: String(u.password || u.password_hash || '$2b$12$invalidplaceholderhash00000000000000000000000'),
          employeeCode: u.employee_code ? String(u.employee_code).slice(0, 60) : null,
          phone: u.phone ? String(u.phone).slice(0, 50) : null,
          department: u.department ? String(u.department).slice(0, 120) : null,
          designation: u.designation ? String(u.designation).slice(0, 120) : null,
          branch: u.branch ? String(u.branch).slice(0, 120) : null,
          reportingManager: u.reporting_manager ? String(u.reporting_manager).slice(0, 150) : null,
          joiningDate: parseDateOnly(u.joining_date),
          soundEnabled: u.sound_enabled !== false,
          voiceEnabled: u.voice_enabled !== false,
          voiceVolume: Number.isFinite(Number(u.voice_volume)) ? Number(u.voice_volume) : 0.8,
          selectedVoice: u.selected_voice ? String(u.selected_voice).slice(0, 150) : null,
          createdAt: parseIstTimestamp(u.created_at),
        });
      }
      const insUsers = await batchInsert('users', userRows, 100, async (c) => {
        const r = await prisma.user.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.users = { source: mongoUsers.length, prepared: userRows.length, inserted: insUsers };

      // B) Departments
      const mongoDepts = await db.collection('departments').find({}).toArray();
      const deptNameToId = new Map<string, string>();
      const deptIdMap = new Map<string, string>();
      const deptRows: any[] = [];
      for (const d of mongoDepts) {
        const lid = mongoIdStr(d._id);
        const uuid = deterministicUuid(sourceDb, 'departments', lid);
        const dName = String(d.name || 'Department').trim().slice(0, 120);
        deptNameToId.set(dName.toLowerCase(), uuid);
        deptIdMap.set(lid, uuid);
        idMapRows.push({ sourceDb, collectionName: 'departments', legacyId: lid, targetUuid: uuid });
        deptRows.push({
          id: uuid,
          companyId,
          legacyMongoId: lid,
          name: dName,
          description: d.description ? String(d.description) : null,
          color: String(d.color || '#6366f1').slice(0, 30),
          createdAt: parseIstTimestamp(d.created_at),
        });
      }
      const insDepts = await batchInsert('departments', deptRows, 100, async (c) => {
        const r = await prisma.department.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.departments = { source: mongoDepts.length, prepared: deptRows.length, inserted: insDepts };

      // C) Employees (Note: NEVER copy plaintext password; only bcrypt passwordHash)
      const mongoEmps = await db.collection('employees').find({}).toArray();
      const empIdMap = new Map<string, string>();
      const empRows: any[] = [];
      for (const e of mongoEmps) {
        const lid = mongoIdStr(e._id);
        const uuid = deterministicUuid(sourceDb, 'employees', lid);
        empIdMap.set(lid, uuid);
        idMapRows.push({ sourceDb, collectionName: 'employees', legacyId: lid, targetUuid: uuid });
        const deptStr = e.department ? String(e.department).trim() : '';
        const deptUuid = deptStr ? deptNameToId.get(deptStr.toLowerCase()) ?? null : null;
        empRows.push({
          id: uuid,
          companyId,
          departmentId: deptUuid,
          legacyMongoId: lid,
          employeeCode: String(e.employee_code || lid.slice(-6).toUpperCase()).slice(0, 60),
          name: String(e.name || 'Employee').slice(0, 150),
          email: String(e.email).trim().toLowerCase().slice(0, 190),
          phone: e.phone ? String(e.phone).slice(0, 50) : null,
          department: deptStr ? deptStr.slice(0, 120) : null,
          designation: e.designation ? String(e.designation).slice(0, 120) : null,
          branch: e.branch ? String(e.branch).slice(0, 120) : null,
          employmentType: String(e.employment_type || 'full_time').slice(0, 40),
          basicSalary: toDec(e.basic_salary, '0'),
          status: String(e.status || 'active').slice(0, 30),
          role: String(e.role || 'employee').slice(0, 30),
          passwordHash: String(e.password || e.password_hash || '$2b$12$invalidplaceholderhash00000000000000000000000'),
          joiningDate: parseDateOnly(e.joining_date),
          dateOfBirth: parseDateOnly(e.date_of_birth),
          profileImage: e.profile_image ? String(e.profile_image) : null,
          reportingManager: e.reporting_manager ? String(e.reporting_manager).slice(0, 150) : null,
          shift: e.shift ? String(e.shift).slice(0, 150) : null,
          isPaused: Boolean(e.is_paused),
          soundEnabled: e.sound_enabled !== false,
          voiceEnabled: e.voice_enabled !== false,
          voiceVolume: Number.isFinite(Number(e.voice_volume)) ? Number(e.voice_volume) : 0.8,
          selectedVoice: e.selected_voice ? String(e.selected_voice).slice(0, 150) : null,
          personalProfile: e.personal_profile ?? undefined,
          emergencyContact: e.emergency_contact ?? undefined,
          employmentDetails: e.employment_details ?? undefined,
          compensationDetails: e.compensation_details ?? undefined,
          itProfile: e.it_profile ?? undefined,
          createdAt: parseIstTimestamp(e.created_at),
        });
      }
      const insEmps = await batchInsert('employees', empRows, 100, async (c) => {
        const r = await prisma.employee.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.employees = { source: mongoEmps.length, prepared: empRows.length, inserted: insEmps };

      // Helper to resolve employee ID from mongo string (including stringified ObjectId or email lookup)
      const resolveEmpId = (raw: any): string | null => {
        const lid = mongoIdStr(raw);
        if (!lid) return null;
        return empIdMap.get(lid) ?? null;
      };

      // D) Teams & normalized TeamMember join rows
      const mongoTeams = await db.collection('teams').find({}).toArray();
      const teamRows: any[] = [];
      const teamMemberRows: Array<{ teamId: string; employeeId: string }> = [];
      for (const t of mongoTeams) {
        const lid = mongoIdStr(t._id);
        const uuid = deterministicUuid(sourceDb, 'teams', lid);
        idMapRows.push({ sourceDb, collectionName: 'teams', legacyId: lid, targetUuid: uuid });
        const dName = t.department ? String(t.department).trim() : '';
        const teamLeadUuid = t.team_lead_id ? resolveEmpId(t.team_lead_id) : null;
        teamRows.push({
          id: uuid,
          companyId,
          departmentId: dName ? deptNameToId.get(dName.toLowerCase()) ?? null : null,
          teamLeadId: teamLeadUuid,
          legacyMongoId: lid,
          name: String(t.name || 'Team').slice(0, 120),
          description: t.description ? String(t.description) : null,
          department: dName ? dName.slice(0, 120) : null,
          createdAt: parseIstTimestamp(t.created_at),
        });
        if (Array.isArray(t.member_ids)) {
          for (const mid of t.member_ids) {
            const empUuid = resolveEmpId(mid);
            if (empUuid) teamMemberRows.push({ teamId: uuid, employeeId: empUuid });
          }
        }
      }
      const insTeams = await batchInsert('teams', teamRows, 100, async (c) => {
        const r = await prisma.team.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      await batchInsert('team_members', teamMemberRows, 200, async (c) => {
        const r = await prisma.teamMember.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.teams = { source: mongoTeams.length, prepared: teamRows.length, inserted: insTeams };

      // E) WFH Requests (must precede attendance_records so wfh_request_id resolves)
      const mongoWfh = await db.collection('wfh').find({}).toArray();
      const wfhIdMap = new Map<string, string>();
      const wfhRows: any[] = [];
      let wfhSkipped = 0;
      for (const w of mongoWfh) {
        const empUuid = resolveEmpId(w.employee_id);
        const sDate = parseDateOnly(w.start_date);
        const eDate = parseDateOnly(w.end_date) ?? sDate;
        if (!empUuid || !sDate || !eDate) {
          wfhSkipped++;
          continue;
        }
        const lid = mongoIdStr(w._id);
        const uuid = deterministicUuid(sourceDb, 'wfh', lid);
        wfhIdMap.set(lid, uuid);
        idMapRows.push({ sourceDb, collectionName: 'wfh', legacyId: lid, targetUuid: uuid });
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
      const insWfh = await batchInsert('wfh_requests', wfhRows, 200, async (c) => {
        const r = await prisma.wfhRequest.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.wfh = { source: mongoWfh.length, prepared: wfhRows.length, inserted: insWfh, skipped: wfhSkipped };

      // F) WFH Status Updates
      const mongoWfhUpdates = await db.collection('wfh_status_updates').find({}).toArray();
      const wfhUpdRows: any[] = [];
      let wfhUpdSkipped = 0;
      for (const u of mongoWfhUpdates) {
        const empUuid = resolveEmpId(u.employee_id);
        const dDate = parseDateOnly(u.date) ?? parseDateOnly(u.created_at);
        if (!empUuid || !dDate) {
          wfhUpdSkipped++;
          continue;
        }
        const lid = mongoIdStr(u._id);
        const uuid = deterministicUuid(sourceDb, 'wfh_status_updates', lid);
        idMapRows.push({ sourceDb, collectionName: 'wfh_status_updates', legacyId: lid, targetUuid: uuid });
        wfhUpdRows.push({
          id: uuid,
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
      const insWfhUpd = await batchInsert('wfh_status_updates', wfhUpdRows, 200, async (c) => {
        const r = await prisma.wfhStatusUpdate.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.wfh_status_updates = {
        source: mongoWfhUpdates.length,
        prepared: wfhUpdRows.length,
        inserted: insWfhUpd,
        skipped: wfhUpdSkipped,
      };

      // G) Attendance Records (Deduplicated safely on (companyId, employeeId, date))
      const mongoAtt = await db.collection('attendance').find({}).toArray();
      const attIdMap = new Map<string, string>();
      const attLidToKey = new Map<string, string>();
      const attKeyMap = new Map<string, string>(); // `${empUuid}:${dateIso}` -> attUuid
      const attRowsByKey = new Map<string, any>();
      let attSkipped = 0;
      for (const a of mongoAtt) {
        const empUuid = resolveEmpId(a.employee_id);
        const dDate = parseDateOnly(a.date);
        if (!empUuid || !dDate) {
          attSkipped++;
          continue;
        }
        const dateIso = dDate.toISOString().slice(0, 10);
        const uniqueKey = `${empUuid}:${dateIso}`;
        const lid = mongoIdStr(a._id);
        const uuid = deterministicUuid(sourceDb, 'attendance', lid);
        attIdMap.set(lid, uuid);
        attLidToKey.set(lid, uniqueKey);
        idMapRows.push({ sourceDb, collectionName: 'attendance', legacyId: lid, targetUuid: uuid });

        if (!attRowsByKey.has(uniqueKey)) {
          attKeyMap.set(uniqueKey, uuid);
          const mappedWfhId = a.wfh_request_id ? wfhIdMap.get(mongoIdStr(a.wfh_request_id)) ?? null : null;
          attRowsByKey.set(uniqueKey, {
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
            taskStatus: a.task_status ? String(a.task_status).slice(0, 20) : null,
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
            checkinLat: toNullableLatLng(a.checkin_lat),
            checkinLng: toNullableLatLng(a.checkin_lng),
            checkinAccuracy: a.checkin_accuracy !== undefined && a.checkin_accuracy !== null ? String(a.checkin_accuracy).slice(0, 50) : null,
            checkinLocation: a.checkin_location ? String(a.checkin_location).slice(0, 150) : null,
            checkinDevice: a.checkin_device ? String(a.checkin_device).slice(0, 150) : null,
            checkinUserAgent: a.checkin_user_agent ? String(a.checkin_user_agent).slice(0, 500) : null,
            checkinPlatform: a.checkin_platform ? String(a.checkin_platform).slice(0, 100) : null,
            checkinLanguage: a.checkin_language ? String(a.checkin_language).slice(0, 50) : null,
            checkinScreen: a.checkin_screen ? String(a.checkin_screen).slice(0, 50) : null,
            checkinTimezone: a.checkin_timezone ? String(a.checkin_timezone).slice(0, 100) : null,
            breaks: Array.isArray(a.breaks) ? a.breaks : undefined,
            createdAt: parseIstTimestamp(a.created_at),
          });
        } else {
          // Point duplicate legacy attendance ID to the surviving UUID for child lookups
          attIdMap.set(lid, attKeyMap.get(uniqueKey)!);
        }
      }
      const attRows = Array.from(attRowsByKey.values());
      const insAtt = await batchInsert('attendance_records', attRows, 400, async (c) => {
        const r = await prisma.attendanceRecord.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      if (!DRY_RUN) {
        // Reconcile against already-persisted PostgreSQL rows (e.g. matching (companyId, employeeId, date)
        // created outside this script) so child break_sessions/break_requests never hit FK violations.
        const persistedAtts = await prisma.attendanceRecord.findMany({
          where: { companyId },
          select: { id: true, employeeId: true, date: true, status: true, source: true, checkIn: true },
        });
        const actualKeyToId = new Map<string, string>();
        let replacedAutoAbsent = 0;
        for (const pa of persistedAtts) {
          const key = `${pa.employeeId}:${pa.date.toISOString().slice(0, 10)}`;
          actualKeyToId.set(key, pa.id);

          // If PostgreSQL has a dummy automatic absent placeholder (check_in = null) while MongoDB
          // has a real attendance punch/check-in for that date, upgrade the row in-place keeping pa.id intact.
          if (pa.status === 'absent' && pa.source === 'automatic' && !pa.checkIn) {
            const mongoRow = attRowsByKey.get(key);
            if (mongoRow && mongoRow.checkIn) {
              const { id: _ignoreId, ...updateFields } = mongoRow;
              await prisma.attendanceRecord.update({
                where: { id: pa.id },
                data: updateFields,
              });
              replacedAutoAbsent++;
            }
          }
        }
        if (replacedAutoAbsent > 0) {
          console.log(`  [Reconciled] Upgraded ${replacedAutoAbsent} automatic absent placeholder(s) to real check-in rows.`);
        }
        for (const [k, actualId] of actualKeyToId.entries()) {
          attKeyMap.set(k, actualId);
        }
        for (const [lid, key] of attLidToKey.entries()) {
          const actualId = actualKeyToId.get(key);
          if (actualId) attIdMap.set(lid, actualId);
        }
      }
      tenantStats.attendance = { source: mongoAtt.length, prepared: attRows.length, inserted: insAtt, skipped: attSkipped };

      // H) Break Sessions
      const mongoBreakSess = await db.collection('break_sessions').find({}).toArray();
      const bsRows: any[] = [];
      let bsSkipped = 0;
      for (const b of mongoBreakSess) {
        const empUuid = resolveEmpId(b.employee_id);
        let attUuid = attIdMap.get(mongoIdStr(b.attendance_id)) ?? null;
        const startedAt = parseNullableTimestamp(b.started_at) ?? parseNullableTimestamp(b.created_at);
        if (!attUuid && empUuid && startedAt) {
          const dIso = startedAt.toISOString().slice(0, 10);
          attUuid = attKeyMap.get(`${empUuid}:${dIso}`) ?? null;
        }
        if (!empUuid || !attUuid || !startedAt) {
          bsSkipped++;
          continue;
        }
        const lid = mongoIdStr(b._id);
        const uuid = deterministicUuid(sourceDb, 'break_sessions', lid);
        idMapRows.push({ sourceDb, collectionName: 'break_sessions', legacyId: lid, targetUuid: uuid });
        bsRows.push({
          id: uuid,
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
      const insBs = await batchInsert('break_sessions', bsRows, 500, async (c) => {
        const r = await prisma.breakSession.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.break_sessions = { source: mongoBreakSess.length, prepared: bsRows.length, inserted: insBs, skipped: bsSkipped };

      // I) Break Requests
      const mongoBreakReqs = await db.collection('break_requests').find({}).toArray();
      const brRows: any[] = [];
      let brSkipped = 0;
      for (const r of mongoBreakReqs) {
        const empUuid = resolveEmpId(r.employee_id);
        const dDate = parseDateOnly(r.date) ?? parseDateOnly(r.created_at);
        if (!empUuid || !dDate) {
          brSkipped++;
          continue;
        }
        const lid = mongoIdStr(r._id);
        const uuid = deterministicUuid(sourceDb, 'break_requests', lid);
        idMapRows.push({ sourceDb, collectionName: 'break_requests', legacyId: lid, targetUuid: uuid });
        const attUuid =
          (r.attendance_id ? attIdMap.get(mongoIdStr(r.attendance_id)) : null) ??
          attKeyMap.get(`${empUuid}:${dDate.toISOString().slice(0, 10)}`) ??
          null;
        brRows.push({
          id: uuid,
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
          workingSecondsCredited: r.working_seconds_credited !== undefined ? Number(r.working_seconds_credited) : null,
          reason: r.reason ? String(r.reason) : null,
          status: String(r.status || 'pending').slice(0, 30),
          approvedBy: r.approved_by ? String(r.approved_by).slice(0, 64) : null,
          approvedAt: parseNullableTimestamp(r.approved_at),
          rejectedBy: r.rejected_by ? String(r.rejected_by).slice(0, 64) : null,
          rejectedAt: parseNullableTimestamp(r.rejected_at),
          createdAt: parseIstTimestamp(r.created_at),
        });
      }
      const insBr = await batchInsert('break_requests', brRows, 500, async (c) => {
        const r = await prisma.breakRequest.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.break_requests = { source: mongoBreakReqs.length, prepared: brRows.length, inserted: insBr, skipped: brSkipped };

      // J) Leaves
      const mongoLeaves = await db.collection('leaves').find({}).toArray();
      const leaveRows: any[] = [];
      let leaveSkipped = 0;
      for (const l of mongoLeaves) {
        const empUuid = resolveEmpId(l.employee_id);
        const sDate = parseDateOnly(l.start_date);
        const eDate = parseDateOnly(l.end_date) ?? sDate;
        if (!empUuid || !sDate || !eDate) {
          leaveSkipped++;
          continue;
        }
        const lid = mongoIdStr(l._id);
        const uuid = deterministicUuid(sourceDb, 'leaves', lid);
        idMapRows.push({ sourceDb, collectionName: 'leaves', legacyId: lid, targetUuid: uuid });
        leaveRows.push({
          id: uuid,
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
      const insLeaves = await batchInsert('leaves', leaveRows, 200, async (c) => {
        const r = await prisma.leave.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.leaves = { source: mongoLeaves.length, prepared: leaveRows.length, inserted: insLeaves, skipped: leaveSkipped };

      // K) Holidays (Deduplicated on (companyId, date))
      const mongoHolidays = await db.collection('holidays').find({}).toArray();
      const holidayRowsByDate = new Map<string, any>();
      let holSkipped = 0;
      for (const h of mongoHolidays) {
        const dDate = parseDateOnly(h.date);
        if (!dDate) {
          holSkipped++;
          continue;
        }
        const lid = mongoIdStr(h._id);
        const uuid = deterministicUuid(sourceDb, 'holidays', lid);
        idMapRows.push({ sourceDb, collectionName: 'holidays', legacyId: lid, targetUuid: uuid });
        const key = dDate.toISOString().slice(0, 10);
        if (!holidayRowsByDate.has(key)) {
          holidayRowsByDate.set(key, {
            id: uuid,
            companyId,
            legacyMongoId: lid,
            title: String(h.title || 'Holiday').slice(0, 200),
            date: dDate,
            description: h.description ? String(h.description) : null,
            createdAt: parseIstTimestamp(h.created_at),
          });
        }
      }
      const holRows = Array.from(holidayRowsByDate.values());
      const insHols = await batchInsert('holidays', holRows, 200, async (c) => {
        const r = await prisma.holiday.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.holidays = { source: mongoHolidays.length, prepared: holRows.length, inserted: insHols, skipped: holSkipped };

      // L) Payroll & Payslips
      const mongoPayroll = await db.collection('payroll').find({}).toArray();
      const payrollIdMap = new Map<string, string>();
      const payrollLidToKey = new Map<string, string>();
      const payrollRowsByKey = new Map<string, any>();
      let payrollSkipped = 0;
      for (const p of mongoPayroll) {
        const empUuid = resolveEmpId(p.employee_id);
        const month = Number(p.month || 0);
        const year = Number(p.year || 0);
        if (!empUuid || !month || !year) {
          payrollSkipped++;
          continue;
        }
        const lid = mongoIdStr(p._id);
        const uuid = deterministicUuid(sourceDb, 'payroll', lid);
        const key = `${empUuid}:${year}:${month}`;
        payrollIdMap.set(lid, uuid);
        payrollLidToKey.set(lid, key);
        idMapRows.push({ sourceDb, collectionName: 'payroll', legacyId: lid, targetUuid: uuid });
        if (!payrollRowsByKey.has(key)) {
          payrollRowsByKey.set(key, {
            id: uuid,
            companyId,
            employeeId: empUuid,
            legacyMongoId: lid,
            month,
            year,
            basicSalary: toDec(p.basic_salary, '0'),
            allowances: toDec(p.allowances, '0'),
            deductions: toDec(p.deductions, '0'),
            netSalary: toDec(p.net_salary, '0'),
            status: String(p.status || 'published').slice(0, 20),
            publishedAt: parseNullableTimestamp(p.published_at),
            createdAt: parseIstTimestamp(p.created_at),
          });
        }
      }
      const payrollRows = Array.from(payrollRowsByKey.values());
      const insPayroll = await batchInsert('payrolls', payrollRows, 200, async (c) => {
        const r = await prisma.payroll.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      if (!DRY_RUN) {
        const persistedPayrolls = await prisma.payroll.findMany({
          where: { companyId },
          select: { id: true, employeeId: true, year: true, month: true },
        });
        const actualPayrollKeyToId = new Map<string, string>();
        for (const pp of persistedPayrolls) {
          actualPayrollKeyToId.set(`${pp.employeeId}:${pp.year}:${pp.month}`, pp.id);
        }
        for (const [lid, key] of payrollLidToKey.entries()) {
          const actualId = actualPayrollKeyToId.get(key);
          if (actualId) payrollIdMap.set(lid, actualId);
        }
      }
      tenantStats.payroll = { source: mongoPayroll.length, prepared: payrollRows.length, inserted: insPayroll, skipped: payrollSkipped };

      const mongoPayslips = await db.collection('payslips').find({}).toArray();
      const payslipRows: any[] = [];
      let payslipSkipped = 0;
      for (const ps of mongoPayslips) {
        const pUuid = payrollIdMap.get(mongoIdStr(ps.payroll_id));
        if (!pUuid) {
          payslipSkipped++;
          continue;
        }
        const lid = mongoIdStr(ps._id);
        const uuid = deterministicUuid(sourceDb, 'payslips', lid);
        idMapRows.push({ sourceDb, collectionName: 'payslips', legacyId: lid, targetUuid: uuid });
        payslipRows.push({
          id: uuid,
          companyId,
          payrollId: pUuid,
          legacyMongoId: lid,
          createdAt: parseIstTimestamp(ps.created_at),
        });
      }
      const insPayslips = await batchInsert('payslips', payslipRows, 200, async (c) => {
        const r = await prisma.payslip.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.payslips = { source: mongoPayslips.length, prepared: payslipRows.length, inserted: insPayslips, skipped: payslipSkipped };

      // M) Notifications
      const mongoNotifs = await db.collection('notifications').find({}).toArray();
      const notifRows: any[] = [];
      for (const n of mongoNotifs) {
        const lid = mongoIdStr(n._id);
        const uuid = deterministicUuid(sourceDb, 'notifications', lid);
        idMapRows.push({ sourceDb, collectionName: 'notifications', legacyId: lid, targetUuid: uuid });

        const rawUserId = mongoIdStr(n.user_id);
        const rawRecId = mongoIdStr(n.recipient_id);
        const rawSrcEmpId = mongoIdStr(n.source_employee_id);

        const mappedUserId =
          userIdMap.get(rawUserId) ?? empIdMap.get(rawUserId) ?? (rawUserId || null);
        const mappedRecId =
          userIdMap.get(rawRecId) ?? empIdMap.get(rawRecId) ?? (rawRecId || mappedUserId);
        const mappedSrcEmp = empIdMap.get(rawSrcEmpId) ?? (rawSrcEmpId || null);

        const extraMeta: Record<string, any> = {};
        for (const k of ['check_in_date', 'check_in_time', 'late_minutes', 'lat', 'lng', 'accuracy', 'device', 'user_agent', 'work_date', 'daily_task_update', 'closed_date', 'decision']) {
          if (n[k] !== undefined) extraMeta[k] = n[k];
        }

        notifRows.push({
          id: uuid,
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
          sourceEmployeeName: n.source_employee_name ? String(n.source_employee_name).slice(0, 150) : null,
          sourceRequestId: n.source_request_id ? String(n.source_request_id).slice(0, 120) : null,
          metadata: Object.keys(extraMeta).length > 0 ? extraMeta : undefined,
          createdAt: parseIstTimestamp(n.created_at),
        });
      }
      const insNotifs = await batchInsert('notifications', notifRows, 500, async (c) => {
        const r = await prisma.notification.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.notifications = { source: mongoNotifs.length, prepared: notifRows.length, inserted: insNotifs };

      // N) Settings + Attendance Settings (Merged cleanly into company_settings)
      const mongoSettings = await db.collection('settings').find({}).toArray();
      const mongoAttSettings = await db.collection('attendance_settings').find({}).toArray();
      const mergedAttCfg: Record<string, any> = {};
      for (const s of mongoAttSettings) {
        if (s.key) mergedAttCfg[String(s.key)] = s.value;
      }
      const settingsByKey = new Map<string, any>();
      for (const s of mongoSettings) {
        const k = String(s.key || '').trim().slice(0, 120);
        if (!k) continue;
        const val = k === 'attendance_settings' && typeof s.value === 'object'
          ? { ...mergedAttCfg, ...s.value }
          : (s.value ?? {});
        settingsByKey.set(k, {
          id: deterministicUuid(sourceDb, 'settings', mongoIdStr(s._id) || k),
          companyId,
          legacyMongoId: mongoIdStr(s._id),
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
      const settingRows = Array.from(settingsByKey.values());
      const insSettings = await batchInsert('company_settings', settingRows, 50, async (c) => {
        const r = await prisma.companySetting.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.settings = {
        source: mongoSettings.length + mongoAttSettings.length,
        prepared: settingRows.length,
        inserted: insSettings,
      };

      // O) Login Attempts
      const mongoLoginAttempts = await db.collection('login_attempts').find({}).toArray();
      const laRows = mongoLoginAttempts.map((a) => ({
        id: deterministicUuid(sourceDb, 'login_attempts', mongoIdStr(a._id)),
        companyId,
        legacyMongoId: mongoIdStr(a._id),
        ip: String(a.ip || '0.0.0.0').slice(0, 64),
        email: String(a.email || '').slice(0, 190),
        success: Boolean(a.success),
        reason: a.reason ? String(a.reason).slice(0, 120) : null,
        createdAt: parseIstTimestamp(a.created_at),
      }));
      const insLa = await batchInsert('login_attempts', laRows, 200, async (c) => {
        const r = await prisma.loginAttempt.createMany({ data: c, skipDuplicates: true });
        return r.count;
      });
      tenantStats.login_attempts = { source: mongoLoginAttempts.length, prepared: laRows.length, inserted: insLa };

      // P) Chat Rooms, Chat Messages, Chat Room Reads, Team Chat Messages
      const existingCols = new Set((await db.listCollections().toArray()).map((c) => c.name));
      if (existingCols.has('chat_rooms')) {
        const mongoRooms = await db.collection('chat_rooms').find({}).toArray();
        const roomIdMap = new Map<string, string>();
        const roomRows = mongoRooms.map((rm) => {
          const lid = mongoIdStr(rm._id);
          const uuid = deterministicUuid(sourceDb, 'chat_rooms', lid);
          roomIdMap.set(lid, uuid);
          idMapRows.push({ sourceDb, collectionName: 'chat_rooms', legacyId: lid, targetUuid: uuid });
          return {
            id: uuid,
            companyId,
            legacyMongoId: lid,
            name: String(rm.name || 'Room').slice(0, 150),
            department: rm.department ? String(rm.department).slice(0, 120) : null,
            type: String(rm.type || 'group').slice(0, 40),
            hrIncluded: Boolean(rm.hr_included),
            createdAt: parseIstTimestamp(rm.created_at),
          };
        });
        const insRooms = await batchInsert('chat_rooms', roomRows, 100, async (c) => {
          const r = await prisma.chatRoom.createMany({ data: c, skipDuplicates: true });
          return r.count;
        });
        tenantStats.chat_rooms = { source: mongoRooms.length, prepared: roomRows.length, inserted: insRooms };

        if (existingCols.has('chat_messages')) {
          const mongoMsgs = await db.collection('chat_messages').find({}).toArray();
          const msgRows: any[] = [];
          for (const m of mongoMsgs) {
            const rUuid = roomIdMap.get(mongoIdStr(m.room_id));
            if (!rUuid) continue;
            const lid = mongoIdStr(m._id);
            const rawSender = mongoIdStr(m.sender_id);
            msgRows.push({
              id: deterministicUuid(sourceDb, 'chat_messages', lid),
              companyId,
              roomId: rUuid,
              legacyMongoId: lid,
              senderId: userIdMap.get(rawSender) ?? empIdMap.get(rawSender) ?? rawSender,
              message: String(m.message || ''),
              deletedAt: parseNullableTimestamp(m.deleted_at),
              createdAt: parseIstTimestamp(m.created_at),
            });
          }
          const insMsgs = await batchInsert('chat_messages', msgRows, 200, async (c) => {
            const r = await prisma.chatMessage.createMany({ data: c, skipDuplicates: true });
            return r.count;
          });
          tenantStats.chat_messages = { source: mongoMsgs.length, prepared: msgRows.length, inserted: insMsgs };
        }

        if (existingCols.has('chat_room_reads')) {
          const mongoReads = await db.collection('chat_room_reads').find({}).toArray();
          const readRowsByKey = new Map<string, any>();
          for (const r of mongoReads) {
            const rUuid = roomIdMap.get(mongoIdStr(r.room_id));
            const rawU = mongoIdStr(r.user_id);
            const uUuid = userIdMap.get(rawU) ?? empIdMap.get(rawU) ?? rawU;
            if (!rUuid || !uUuid) continue;
            const key = `${uUuid}:${rUuid}`;
            if (!readRowsByKey.has(key)) {
              readRowsByKey.set(key, {
                id: deterministicUuid(sourceDb, 'chat_room_reads', mongoIdStr(r._id)),
                companyId,
                roomId: rUuid,
                userId: String(uUuid).slice(0, 64),
                lastReadAt: parseIstTimestamp(r.last_read_at),
              });
            }
          }
          const readRows = Array.from(readRowsByKey.values());
          const insReads = await batchInsert('chat_room_reads', readRows, 200, async (c) => {
            const r = await prisma.chatRoomRead.createMany({ data: c, skipDuplicates: true });
            return r.count;
          });
          tenantStats.chat_room_reads = { source: mongoReads.length, prepared: readRows.length, inserted: insReads };
        }
      }

      if (existingCols.has('team_chat_messages')) {
        const mongoTcm = await db.collection('team_chat_messages').find({}).toArray();
        const tcmRows = mongoTcm.map((m) => {
          const rawAuthor = mongoIdStr(m.author_id);
          return {
            id: deterministicUuid(sourceDb, 'team_chat_messages', mongoIdStr(m._id)),
            companyId,
            legacyMongoId: mongoIdStr(m._id),
            conversationId: String(m.conversation_id || 'general').slice(0, 120),
            authorId: rawAuthor ? (userIdMap.get(rawAuthor) ?? empIdMap.get(rawAuthor) ?? rawAuthor).slice(0, 64) : null,
            author: m.author ? String(m.author).slice(0, 150) : null,
            role: m.role ? String(m.role).slice(0, 50) : null,
            text: String(m.text || ''),
            attachments: m.attachments ?? undefined,
            replyTo: m.reply_to ?? undefined,
            edited: Boolean(m.edited),
            reactions: m.reactions ?? undefined,
            status: m.status ? String(m.status).slice(0, 30) : null,
            createdAt: parseIstTimestamp(m.created_at),
          };
        });
        const insTcm = await batchInsert('team_chat_messages', tcmRows, 200, async (c) => {
          const r = await prisma.teamChatMessage.createMany({ data: c, skipDuplicates: true });
          return r.count;
        });
        tenantStats.team_chat_messages = { source: mongoTcm.length, prepared: tcmRows.length, inserted: insTcm };
      }

      summary.tenants[sourceDb] = tenantStats;
    }

    // Store Migration ID Maps cleanly
    await batchInsert('migration_id_maps', idMapRows, 1000, async (c) => {
      const r = await prisma.migrationIdMap.createMany({ data: c, skipDuplicates: true });
      return r.count;
    });

    summary.completedAt = new Date().toISOString();
    const reportsDir = path.resolve(__dirname, '../reports');
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.writeFileSync(
      path.join(reportsDir, DRY_RUN ? 'dry-run-summary.json' : 'migration-summary.json'),
      JSON.stringify(summary, null, 2),
      'utf8',
    );
    console.log(`\n[Complete] ${DRY_RUN ? 'Dry-run' : 'Migration'} finished cleanly.\n`);
  } finally {
    await prisma.$disconnect();
    await mongo.close();
  }
}

main().catch((err) => {
  console.error('[Migration Error]', err);
  process.exit(1);
});
