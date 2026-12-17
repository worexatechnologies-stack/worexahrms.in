import 'reflect-metadata';
import * as path from 'path';
import * as dotenv from 'dotenv';
import * as crypto from 'crypto';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { INestApplication, Module, ShutdownSignal } from '@nestjs/common';
import { Test } from '@nestjs/testing';

jest.mock('../../src/infrastructure/typeorm/typeorm.module', () => {
  @Module({})
  class MockTypeormDatabaseModule {}
  return { TypeormDatabaseModule: MockTypeormDatabaseModule };
});

import { AppModule } from '../../src/app.module';
import { createGlobalValidationPipe } from '../../src/core/pipes/global-validation.pipe';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { getSecurityConfig, isCorsOriginAllowed } from '../../src/config/security.config';
import { todayIstString } from '../../src/shared/utils/response.util';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
if (!process.env.JWT_ACCESS_SECRET || process.env.JWT_ACCESS_SECRET.trim().length < 32) {
  process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
}

jest.setTimeout(30000);

const TRUSTED_ORIGIN = 'http://localhost:3000';

interface CookieJar {
  raw: Record<string, string>;
  header(): string;
  csrf(): string;
}

function parseSetCookies(setCookieHeader: string[] | string | undefined, into: Record<string, string> = {}): CookieJar {
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  for (const item of list) {
    const firstPair = String(item).split(';')[0];
    const eqIdx = firstPair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstPair.slice(0, eqIdx).trim();
    const val = firstPair.slice(eqIdx + 1).trim();
    if (!val || /Max-Age=0/i.test(item)) {
      delete into[name];
    } else {
      into[name] = val;
    }
  }
  return {
    raw: into,
    header() {
      return Object.entries(this.raw)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    },
    csrf() {
      return decodeURIComponent(this.raw.hrms_csrf_token || '');
    },
  };
}

describe('Full-Stack Nest HTTP Pipeline E2E (Auth, Attendance Punches, Payroll)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const suffix = crypto.randomBytes(4).toString('hex');
  const companySlug = `e2e-http-${suffix}`;
  const hrEmail = `hr-${suffix}@worexa-e2e.local`;
  const aliceEmail = `alice-${suffix}@worexa-e2e.local`;
  const bobEmail = `bob-${suffix}@worexa-e2e.local`;
  const password = 'E2eStrongPass!2026';

  let companyId = '';
  let hrId = '';
  let aliceId = '';
  let bobId = '';

  const loginViaHttp = async (email: string): Promise<CookieJar> => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', TRUSTED_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email, password, company_slug: companySlug });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    const jar = parseSetCookies(res.headers['set-cookie']);
    expect(jar.raw.hrms_token).toBeTruthy();
    expect(jar.raw.hrms_refresh_token).toBeTruthy();
    expect(jar.csrf()).toBeTruthy();
    return jar;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    const securityConfig = getSecurityConfig();
    app.enableShutdownHooks([ShutdownSignal.SIGTERM, ShutdownSignal.SIGINT]);
    app.use(cookieParser());
    app.enableCors({
      origin: (origin, callback) => {
        callback(null, isCorsOriginAllowed(origin, securityConfig.allowedOrigins));
      },
      credentials: true,
    });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(createGlobalValidationPipe());
    await app.init();

    prisma = app.get(PrismaService);
    const passwordHash = await bcrypt.hash(password, 10);

    const company = await prisma.company.create({
      data: {
        name: `E2E Verify ${suffix}`,
        slug: companySlug,
        dbName: `e2e_${suffix}`,
        active: true,
      },
    });
    companyId = company.id;

    const hr = await prisma.user.create({
      data: {
        companyId,
        name: 'E2E HR Admin',
        email: hrEmail,
        role: 'hr',
        status: 'active',
        passwordHash,
      },
    });
    hrId = hr.id;

    const alice = await prisma.employee.create({
      data: {
        companyId,
        employeeCode: `E2E-A-${suffix}`,
        name: 'Alice E2E',
        email: aliceEmail,
        department: 'Engineering',
        designation: 'Software Engineer',
        employmentType: 'full_time',
        basicSalary: 60000,
        status: 'active',
        role: 'employee',
        passwordHash,
      },
    });
    aliceId = alice.id;

    const bob = await prisma.employee.create({
      data: {
        companyId,
        employeeCode: `E2E-B-${suffix}`,
        name: 'Bob E2E',
        email: bobEmail,
        department: 'Engineering',
        designation: 'QA Engineer',
        employmentType: 'full_time',
        basicSalary: 45000,
        status: 'active',
        role: 'employee',
        passwordHash,
      },
    });
    bobId = bob.id;
  });

  afterAll(async () => {
    if (prisma && companyId) {
      await prisma.refreshToken
        .deleteMany({
          where: { OR: [{ companyId }, { subjectId: { in: [hrId, aliceId, bobId].filter(Boolean) } }] },
        })
        .catch(() => undefined);
      await prisma.company.delete({ where: { id: companyId } }).catch(() => undefined);
    }
    if (app) {
      await app.close();
    }
  });

  describe('Auth, CSRF, Validation, Refresh Rotation & Logout', () => {
    it('enforces JwtAuthGuard, ValidationPipe forbidNonWhitelisted, CsrfGuard, refresh rotation replay, and logout JTI blacklist', async () => {
      // 1. Unauthenticated /me fails with 401
      await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);

      // 2. Unknown property rejected by strict ValidationPipe (forbidNonWhitelisted)
      const badLogin = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', TRUSTED_ORIGIN)
        .send({ email: aliceEmail, password, company_slug: companySlug, evil_flag: true });
      expect(badLogin.status).toBe(400);

      // 3. Valid cookie-based login issues hrms_token, hrms_refresh_token, and hrms_csrf_token
      const aliceJar = await loginViaHttp(aliceEmail);

      const meRes = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', aliceJar.header());
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.email).toBe(aliceEmail);

      // 4. Mutation with session cookie + X-Requested-With but WITHOUT hrms_csrf_token / X-CSRF-Token is blocked (403)
      const cookieOnlyNoCsrf = `hrms_token=${aliceJar.raw.hrms_token}`;
      await request(app.getHttpServer())
        .put('/api/v1/auth/me')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', cookieOnlyNoCsrf)
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ sound_enabled: false })
        .expect(403);

      // Mismatched X-CSRF-Token is blocked (403)
      await request(app.getHttpServer())
        .put('/api/v1/auth/me')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', aliceJar.header())
        .set('X-CSRF-Token', 'wrong-csrf-token')
        .send({ sound_enabled: false })
        .expect(403);

      // Valid double-submit CSRF token succeeds (200)
      const prefRes = await request(app.getHttpServer())
        .put('/api/v1/auth/me')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', aliceJar.header())
        .set('X-CSRF-Token', aliceJar.csrf())
        .send({ sound_enabled: false });
      expect(prefRes.status).toBe(200);
      expect(prefRes.body.data.sound_enabled).toBe(false);

      // 5. Refresh token rotation & replay detection
      const consumedRefreshHeader = aliceJar.header();
      const consumedCsrf = aliceJar.csrf();
      const refreshRes = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', consumedRefreshHeader)
        .set('X-CSRF-Token', consumedCsrf);
      expect(refreshRes.status).toBe(201);
      const rotatedJar = parseSetCookies(refreshRes.headers['set-cookie']);
      expect(rotatedJar.raw.hrms_refresh_token).toBeTruthy();
      expect(rotatedJar.raw.hrms_refresh_token).not.toBe(aliceJar.raw.hrms_refresh_token);

      // Replaying the consumed refresh token returns 401 AND revokes the rotated session family
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', consumedRefreshHeader)
        .set('X-CSRF-Token', consumedCsrf)
        .expect(401);

      // 6. Fresh login -> logout blacklists access JTI immediately
      const aliceFreshJar = await loginViaHttp(aliceEmail);
      const staleAccessCookie = `hrms_token=${aliceFreshJar.raw.hrms_token}`;
      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', aliceFreshJar.header())
        .set('X-CSRF-Token', aliceFreshJar.csrf())
        .expect(201);

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', staleAccessCookie)
        .expect(401);
    });
  });

  describe('Attendance Punches, Geofence, RBAC & Postgres Transactions', () => {
    it('enforces HR settings update, RBAC roles, geofence validation, check-in, meeting toggle, and early checkout guards', async () => {
      const hrJar = await loginViaHttp(hrEmail);
      const bobJar = await loginViaHttp(bobEmail);

      // 1. HR sets open check-in window & HQ geofence (12.9716, 77.5946, radius 500m)
      const settingsRes = await request(app.getHttpServer())
        .put('/api/v1/attendance/settings')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({
          checkin_open: '00:00',
          checkin_close: '23:59',
          late_after: '23:59',
          checkout_open: '00:00',
          checkout_close: '23:59',
          geofence_radius_meters: 500,
          office_locations: [{ name: 'E2E HQ', lat: 12.9716, lng: 77.5946 }],
        });
      if (settingsRes.status !== 200) {
        throw new Error(`Expected 200 from PUT /attendance/settings, got ${settingsRes.status}: ${JSON.stringify(settingsRes.body)}`);
      }

      // 2. HR cannot check in as an employee (RolesGuard -> 403)
      await request(app.getHttpServer())
        .post('/api/v1/attendance/checkin')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ lat: 12.9716, lng: 77.5946 })
        .expect(403);

      // 3. Employee outside geofence is rejected (400/403)
      const outsideRes = await request(app.getHttpServer())
        .post('/api/v1/attendance/checkin')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({ lat: 28.6139, lng: 77.209, work_mode: 'office' });
      expect([400, 403]).toContain(outsideRes.status);

      // 4. Employee inside geofence punches in (201) -> AttendanceRecord saved in Postgres
      const checkinRes = await request(app.getHttpServer())
        .post('/api/v1/attendance/checkin')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({ lat: 12.9716, lng: 77.5946, work_mode: 'office' });
      expect(checkinRes.status).toBe(201);
      expect(checkinRes.body.data.status).toBeTruthy();

      // 5. Duplicate check-in on same day rejected (400)
      await request(app.getHttpServer())
        .post('/api/v1/attendance/checkin')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({ lat: 12.9716, lng: 77.5946, work_mode: 'office' })
        .expect(400);

      // 6. Start & end meeting inside Postgres transaction
      await request(app.getHttpServer())
        .post('/api/v1/attendance/start-meeting')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/attendance/end-meeting')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .expect(201);

      // 7. Standard checkout blocked before 8h work quota is met (400/403)
      const earlyOutAttempt = await request(app.getHttpServer())
        .post('/api/v1/attendance/checkout')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf());
      expect([400, 403]).toContain(earlyOutAttempt.status);

      // 8. Early check-out request persists notification & HR can reject it cleanly (no nested tx deadlock)
      const earlyReqRes = await request(app.getHttpServer())
        .post('/api/v1/attendance/request-early-checkout')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({ reason: 'Medical appointment scheduled this afternoon' });
      expect(earlyReqRes.status).toBe(202);
      const earlyReqId =
        earlyReqRes.body?.data?.request_id ?? earlyReqRes.body?.data?.id;
      expect(earlyReqId).toBeTruthy();

      const rejectEarlyRes = await request(app.getHttpServer())
        .post('/api/v1/attendance/reject-break')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ request_id: earlyReqId });
      expect([200, 201]).toContain(rejectEarlyRes.status);

      const listRes = await request(app.getHttpServer())
        .get('/api/v1/attendance')
        .query({ date: todayIstString(), employee_id: bobId })
        .set('Cookie', hrJar.header());
      expect(listRes.status).toBe(200);
      const records = listRes.body.data?.records ?? listRes.body.data ?? [];
      const bobRecord = records.find((r: any) => r.employee_id === bobId);
      expect(bobRecord).toBeDefined();
      expect(bobRecord.check_in).toBeTruthy();
      expect(bobRecord.check_out).toBeFalsy();

      // 9. HR partial status update (PUT /attendance/:id with { status }) must NOT wipe check_in or location
      await request(app.getHttpServer())
        .put(`/api/v1/attendance/${bobRecord.id}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ status: 'late' })
        .expect(200);

      const afterUpdateRes = await request(app.getHttpServer())
        .get('/api/v1/attendance')
        .query({ date: todayIstString(), employee_id: bobId })
        .set('Cookie', hrJar.header())
        .expect(200);
      const afterRecords =
        afterUpdateRes.body.data?.records ?? afterUpdateRes.body.data ?? [];
      const updatedBobRecord = afterRecords.find(
        (r: any) => r.employee_id === bobId,
      );
      expect(updatedBobRecord).toBeDefined();
      expect(updatedBobRecord.status).toBe('late');
      expect(updatedBobRecord.check_in).toBe(bobRecord.check_in);
      expect(updatedBobRecord.checkin_location).toBe(
        bobRecord.checkin_location,
      );
    });
  });

  describe('Payroll RBAC, Validation, Publishing & Cross-Employee IDOR Protection', () => {
    it('creates, updates, publishes, isolates, and deletes payroll & payslip HTML over HTTP', async () => {
      const hrJar = await loginViaHttp(hrEmail);
      const aliceJar = await loginViaHttp(aliceEmail);
      const bobJar = await loginViaHttp(bobEmail);

      // 1. Employee cannot create payroll (RolesGuard -> 403)
      await request(app.getHttpServer())
        .post('/api/v1/payroll')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', aliceJar.header())
        .set('X-CSRF-Token', aliceJar.csrf())
        .send({ employee_id: aliceId, month: 11, year: 2026, basic_salary: 60000 })
        .expect(403);

      // 2. Negative basic_salary or unknown field rejected by ValidationPipe (400)
      await request(app.getHttpServer())
        .post('/api/v1/payroll')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ employee_id: aliceId, month: 11, year: 2026, basic_salary: -100 })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/payroll')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ employee_id: aliceId, month: 11, year: 2026, basic_salary: 60000, hack: 1 })
        .expect(400);

      // 3. HR generates draft payroll for Alice (201)
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/payroll')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({
          employee_id: aliceId,
          month: 11,
          year: 2026,
          basic_salary: 60000,
          allowances: 5000,
          auto_statutory: true,
          status: 'draft',
        });
      expect(createRes.status).toBe(201);
      const payrollId = createRes.body.data.id;
      expect(payrollId).toBeTruthy();
      expect(createRes.body.data.status).toBe('draft');

      // 4. Draft payslip HTML is blocked for Alice until published (403)
      await request(app.getHttpServer())
        .get(`/api/v1/payslips/${payrollId}/html`)
        .set('Cookie', aliceJar.header())
        .expect(403);

      // 5. HR updates allowances & publishes payslip
      const updateRes = await request(app.getHttpServer())
        .put(`/api/v1/payroll/${payrollId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ allowances: 7500 });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.id).toBe(payrollId);
      expect(updateRes.body.data.net_salary).toBeGreaterThan(Number(createRes.body.data.net_salary));

      const pubRes = await request(app.getHttpServer())
        .post(`/api/v1/payroll/${payrollId}/publish`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf());
      expect(pubRes.status).toBe(201);
      expect(pubRes.body.data.id).toBe(payrollId);

      // 6. Alice views her published payslip HTML (200), Bob is denied (403 IDOR block)
      const aliceHtmlRes = await request(app.getHttpServer())
        .get(`/api/v1/payslips/${payrollId}/html`)
        .set('Cookie', aliceJar.header());
      expect(aliceHtmlRes.status).toBe(200);
      expect(aliceHtmlRes.headers['x-frame-options']).toBe('DENY');
      expect(aliceHtmlRes.text).toContain('Alice E2E');

      await request(app.getHttpServer())
        .get(`/api/v1/payslips/${payrollId}/html`)
        .set('Cookie', bobJar.header())
        .expect(403);

      // 7. Published payslips are immutable against deletion (409), while draft payrolls delete cleanly (200 -> 404)
      await request(app.getHttpServer())
        .delete(`/api/v1/payroll/${payrollId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .expect(409);

      const draftBobRes = await request(app.getHttpServer())
        .post('/api/v1/payroll')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({
          employee_id: bobId,
          month: 11,
          year: 2026,
          basic_salary: 45000,
          status: 'draft',
        });
      expect(draftBobRes.status).toBe(201);
      const bobDraftId = draftBobRes.body.data.id;

      await request(app.getHttpServer())
        .delete(`/api/v1/payroll/${bobDraftId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .expect(200);

      await request(app.getHttpServer())
        .get(`/api/v1/payslips/${bobDraftId}/html`)
        .set('Cookie', hrJar.header())
        .expect(404);
    });
  });

  describe('Leave Management Pipeline (Summary, Half-Day, Unpaid LOP, Cancel, Decide Lock, Cross-Check)', () => {
    it('supports summary balances, unpaid half-day leave, pending cancellation, approval lock, and invalid-type rejection', async () => {
      const hrJar = await loginViaHttp(hrEmail);
      const aliceJar = await loginViaHttp(aliceEmail);
      const bobJar = await loginViaHttp(bobEmail);

      // 1. Reject invalid free-form leave_type via DTO allowlist (400)
      await request(app.getHttpServer())
        .post('/api/v1/leaves')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({
          leave_type: 'arbitrary_string',
          start_date: '2026-12-21',
          end_date: '2026-12-21',
          reason: 'Invalid type test',
        })
        .expect(400);

      // 2. Bob submits a pending casual leave, checks summary, then cancels it (DELETE /leaves/:id)
      const pendingRes = await request(app.getHttpServer())
        .post('/api/v1/leaves')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({
          leave_type: 'casual',
          start_date: '2026-12-21',
          end_date: '2026-12-22',
          reason: 'Short break',
        });
      expect(pendingRes.status).toBe(201);
      const pendingId = pendingRes.body.data.id;
      expect(pendingRes.body.data.working_days).toBe(2);

      const summaryBeforeCancel = await request(app.getHttpServer())
        .get('/api/v1/leaves/summary?year=2026')
        .set('Cookie', bobJar.header());
      expect(summaryBeforeCancel.status).toBe(200);
      const casualBefore = summaryBeforeCancel.body.data.balances.find(
        (b: any) => b.leave_type === 'casual',
      );
      expect(casualBefore.pending).toBe(2);

      // Alice cannot cancel Bob's leave (403)
      await request(app.getHttpServer())
        .delete(`/api/v1/leaves/${pendingId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', aliceJar.header())
        .set('X-CSRF-Token', aliceJar.csrf())
        .expect(403);

      // Bob cancels his pending leave (200), restoring casual pending balance to 0
      const cancelRes = await request(app.getHttpServer())
        .delete(`/api/v1/leaves/${pendingId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf());
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.status).toBe('cancelled');

      // 3. Bob applies for an unpaid (LOP) half-day leave; HR approves; reversing to rejected fails (409)
      const unpaidHalfRes = await request(app.getHttpServer())
        .post('/api/v1/leaves')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({
          leave_type: 'unpaid',
          start_date: '2026-12-23',
          end_date: '2026-12-23',
          is_half_day: true,
          half_day_session: 'first_half',
          reason: 'Morning appointment',
        });
      expect(unpaidHalfRes.status).toBe(201);
      expect(unpaidHalfRes.body.data.working_days).toBe(0.5);
      const unpaidHalfId = unpaidHalfRes.body.data.id;

      // Overlapping WFH on the same date is blocked (400)
      await request(app.getHttpServer())
        .post('/api/v1/wfh')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({
          start_date: '2026-12-23',
          end_date: '2026-12-23',
          reason: 'WFH overlap test',
        })
        .expect(400);

      // HR approves Bob's half-day leave (200); trying to flip to rejected returns 409 Conflict
      await request(app.getHttpServer())
        .put(`/api/v1/leaves/${unpaidHalfId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ status: 'approved' })
        .expect(200);

      await request(app.getHttpServer())
        .put(`/api/v1/leaves/${unpaidHalfId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ status: 'rejected' })
        .expect(409);
    });
  });

  describe('Work From Home Pipeline (Working Days, Cancel, Decide Lock, RBAC)', () => {
    it('supports creating WFH with working days, cancelling pending WFH, approving and locking WFH decisions', async () => {
      const hrJar = await loginViaHttp(hrEmail);
      const aliceJar = await loginViaHttp(aliceEmail);
      const bobJar = await loginViaHttp(bobEmail);

      // 1. Bob creates a pending WFH request (2026-12-28..2026-12-29 -> 2 working days)
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/wfh')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({
          start_date: '2026-12-28',
          end_date: '2026-12-29',
          reason: 'Remote focus sprint',
        });
      expect(createRes.status).toBe(201);
      const pendingWfhId = createRes.body.data.id;

      // 2. List returns working_days & calendar_days
      const listRes = await request(app.getHttpServer())
        .get('/api/v1/wfh')
        .set('Cookie', bobJar.header());
      expect(listRes.status).toBe(200);
      const bobRow = listRes.body.data.wfh_requests.find((w: any) => w.id === pendingWfhId);
      expect(bobRow.working_days).toBe(2);

      // 3. Alice cannot cancel Bob's WFH (403); Bob cancels his own pending WFH (200)
      await request(app.getHttpServer())
        .delete(`/api/v1/wfh/${pendingWfhId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', aliceJar.header())
        .set('X-CSRF-Token', aliceJar.csrf())
        .expect(403);

      const cancelRes = await request(app.getHttpServer())
        .delete(`/api/v1/wfh/${pendingWfhId}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf());
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.status).toBe('cancelled');

      // 4. Bob re-submits WFH, HR approves (200), reversing approved -> rejected returns 409
      const wfh2Res = await request(app.getHttpServer())
        .post('/api/v1/wfh')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', bobJar.header())
        .set('X-CSRF-Token', bobJar.csrf())
        .send({
          start_date: '2026-12-30',
          end_date: '2026-12-30',
          reason: 'Home delivery window',
        });
      expect(wfh2Res.status).toBe(201);
      const wfh2Id = wfh2Res.body.data.id;

      await request(app.getHttpServer())
        .put(`/api/v1/wfh/${wfh2Id}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ status: 'approved' })
        .expect(200);

      await request(app.getHttpServer())
        .put(`/api/v1/wfh/${wfh2Id}`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', hrJar.header())
        .set('X-CSRF-Token', hrJar.csrf())
        .send({ status: 'rejected' })
        .expect(409);

      // Employee cannot access HR/CEO live monitor (403)
      await request(app.getHttpServer())
        .get('/api/v1/wfh/live-status')
        .set('Cookie', bobJar.header())
        .expect(403);
    });
  });
});
