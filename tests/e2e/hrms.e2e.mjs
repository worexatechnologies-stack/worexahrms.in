import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HRMS_ROOT = path.resolve(__dirname, '../..');
dotenv.config({ path: path.join(HRMS_ROOT, 'apps/api/.env') });

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const API_URL = 'http://127.0.0.1:4000';
const WEB_URL = 'http://127.0.0.1:3000';

async function waitForHttp(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return res;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  const prisma = new PrismaClient();
  await prisma.$connect();

  const worexa = await prisma.company.findUnique({ where: { slug: 'worexa' } });
  assert(worexa, 'Worexa company must exist in PostgreSQL');

  const qaPassword = 'QaTestPass!2026';
  const bHash = await bcrypt.hash(qaPassword, 10);
  const phpStyleHash = `$2y$${bHash.slice(4)}`;

  const qaHrEmail = 'qa-hr@worexa-verify.local';
  const qaEmpEmail = 'qa-emp@worexa-verify.local';

  await prisma.user.deleteMany({ where: { email: qaHrEmail } });
  await prisma.employee.deleteMany({ where: { email: qaEmpEmail } });

  const qaHr = await prisma.user.create({
    data: {
      companyId: worexa.id,
      name: 'QA HR Admin',
      email: qaHrEmail,
      role: 'hr',
      status: 'active',
      passwordHash: phpStyleHash,
      soundEnabled: false,
      voiceEnabled: false,
    },
  });

  const qaEmp = await prisma.employee.create({
    data: {
      companyId: worexa.id,
      employeeCode: 'QAVER01',
      name: 'QA Test Employee',
      email: qaEmpEmail,
      department: 'Engineering',
      designation: 'QA Engineer',
      status: 'active',
      role: 'employee',
      basicSalary: 45000,
      passwordHash: phpStyleHash,
      soundEnabled: false,
      voiceEnabled: false,
    },
  });

  let apiProc;
  let webProc;
  let browser;

  try {
    console.log('[E2E] Starting NestJS API (:4000) and Next.js Web (:3000)...');
    apiProc = spawn('node', ['apps/api/dist/main.js'], {
      cwd: HRMS_ROOT,
      env: { ...process.env, PORT: '4000' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    webProc = spawn('npx', ['next', 'start', '-p', '3000'], {
      cwd: path.join(HRMS_ROOT, 'apps/web'),
      env: { ...process.env, PORT: '3000', API_INTERNAL_URL: API_URL, NEXT_PUBLIC_API_URL: '/api/v1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });

    await waitForHttp(`${API_URL}/api/v1/health`, 30000);
    await waitForHttp(`${WEB_URL}/login`, 30000);
    console.log('[E2E] Both servers online.');

    // 1. Health & Swagger check
    const healthRes = await fetch(`${API_URL}/api/v1/health`);
    const healthJson = await healthRes.json();
    assert(healthRes.status === 200 && healthJson.success === true, 'Health endpoint should return 200 OK');
    const docsRes = await fetch(`${API_URL}/api/docs`);
    assert(docsRes.status === 200, 'Swagger /api/docs should return 200 OK');
    console.log('[E2E] Health & Swagger checks passed.');

    // 2. Playwright Browser Verification
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
    });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const pageErrors = [];
    const server5xx = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) {
        server5xx.push(`${res.status()} ${res.url()}`);
      }
    });

    // Unauthenticated access redirects to /login
    await page.goto(`${WEB_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForURL('**/login', { timeout: 15000 });
    await page.waitForSelector('input[type="email"]', { timeout: 10000 });
    console.log('[E2E] Unauthenticated redirect to /login verified.');

    // Login as HR (with PHP $2y$ hash)
    await page.fill('input[type="email"]', qaHrEmail);
    await page.fill('input[type="password"]', qaPassword);
    await Promise.all([
      page.waitForURL(`${WEB_URL}/`, { timeout: 15000 }),
      page.click('button[type="submit"]'),
    ]);

    await page.waitForSelector('.sidebar', { timeout: 15000 });
    await page.waitForTimeout(1200);
    const tourClose = await page.$('button[aria-label="Close Tour"]');
    if (tourClose) {
      await tourClose.click();
      await page.waitForTimeout(300);
    }
    const hrBodyText = await page.innerText('body');
    assert(
      hrBodyText.includes('Overview Dashboard') || hrBodyText.includes('29'),
      'HR Dashboard should display migrated employee metrics',
    );
    console.log('[E2E] HR Login + Dashboard verified.');

    // Navigate all HR routes
    const hrRoutes = [
      '/employees',
      '/departments',
      '/attendance',
      '/payroll',
      '/leaves',
      '/wfh',
      '/holidays',
      '/activity-logs',
      '/recruitment',
      '/performance',
      '/helpdesk',
      '/letters',
    ];

    for (const rPath of hrRoutes) {
      await page.goto(`${WEB_URL}${rPath}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(600);
      const txt = await page.innerText('body');
      assert(txt.length > 80, `Route ${rPath} rendered empty content`);
      console.log(`  [E2E HR Route OK] ${rPath}`);
    }

    // Check migrated payroll HTML payslip endpoint using browser authenticated cookie jar
    const samplePayroll = await prisma.payroll.findFirst({ where: { companyId: worexa.id } });
    if (samplePayroll) {
      const psRes = await context.request.get(`${WEB_URL}/api/v1/payslips/${samplePayroll.id}/html`);
      const psHtml = await psRes.text();
      assert(
        psRes.status() === 200 && psHtml.toLowerCase().includes('payslip'),
        `Migrated payslip HTML should render cleanly (got status=${psRes.status()})`,
      );
      console.log('[E2E] Migrated Payslip HTML generation verified.');
    }

    // Logout HR cleanly
    await page.click('button[aria-label="Logout"]');
    await page.waitForURL('**/login', { timeout: 15000 });
    console.log('[E2E] HR Logout verified.');

    // Login as Employee
    await page.fill('input[type="email"]', qaEmpEmail);
    await page.fill('input[type="password"]', qaPassword);
    await Promise.all([
      page.waitForURL(`${WEB_URL}/`, { timeout: 15000 }),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForSelector('.sidebar', { timeout: 15000 });
    await page.waitForTimeout(1000);
    console.log('[E2E] Employee Login + Self-Service Dashboard verified.');

    for (const empPath of ['/attendance', '/attendance-sheet', '/leaves', '/wfh', '/payslips', '/directory']) {
      await page.goto(`${WEB_URL}${empPath}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(500);
      const txt = await page.innerText('body');
      assert(txt.length > 60, `Employee route ${empPath} rendered empty`);
      console.log(`  [E2E Employee Route OK] ${empPath}`);
    }

    // Verify Employee RBAC redirect away from HR-only /employees
    await page.goto(`${WEB_URL}/employees`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    assert(page.url().replace(WEB_URL, '') === '/', 'Employee must be redirected away from HR-only /employees');
    console.log('[E2E] Frontend RBAC guard verified.');

    assert(pageErrors.length === 0, `Uncaught page errors found: ${pageErrors.join(' | ')}`);
    assert(server5xx.length === 0, `5xx responses encountered: ${server5xx.join(' | ')}`);

    console.log('\n[E2E SUCCESS] All API, Auth ($2y$ bcrypt), RBAC, and Next.js App Router UI checks passed cleanly!\n');
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (apiProc?.pid) try { process.kill(-apiProc.pid, 'SIGTERM'); } catch {}
    if (webProc?.pid) try { process.kill(-webProc.pid, 'SIGTERM'); } catch {}

    await prisma.loginAttempt.deleteMany({ where: { email: { in: [qaHrEmail, qaEmpEmail] } } }).catch(() => {});
    await prisma.notification.deleteMany({
      where: {
        OR: [{ userId: qaHr.id }, { userId: qaEmp.id }, { sourceEmployeeId: qaEmp.id }],
      },
    }).catch(() => {});
    await prisma.refreshToken.deleteMany({ where: { subjectId: { in: [qaHr.id, qaEmp.id] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [qaHr.id, qaEmp.id] } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: qaHr.id } }).catch(() => {});
    await prisma.employee.deleteMany({ where: { id: qaEmp.id } }).catch(() => {});
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[E2E FAILED]', err);
  process.exit(1);
});
