#!/usr/bin/env node
/**
 * Performance regression guardrail for Worexa HRMS.
 * Catches common LCP/INP/DB bottlenecks introduced by future code edits.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), '..');

function readRel(relPath) {
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

const failures = [];

// 1. CSS checks: render-blocking @import fonts, fixed body attachment, heavy blur(40px) on solid cards
const globalsCss = readRel('apps/web/src/styles/globals.css');
if (/@import\s+url\(['"]?https?:\/\/fonts\.googleapis\.com/i.test(globalsCss)) {
  failures.push(
    'apps/web/src/styles/globals.css contains render-blocking @import url(fonts.googleapis.com); use next/font in app/layout.tsx instead.',
  );
}
if (/body\s*\{[^}]*background-attachment\s*:\s*fixed/i.test(globalsCss)) {
  failures.push(
    'apps/web/src/styles/globals.css sets background-attachment: fixed on body, causing scroll repaint overhead.',
  );
}
for (const cls of ['.exec-kpi{', '.exec-panel{', '.self-panel{', '.self-actions button{', '.self-metrics article{', '.self-tool-list button{']) {
  const idx = globalsCss.indexOf(cls);
  if (idx !== -1) {
    const blockEnd = globalsCss.indexOf('}', idx);
    const block = blockEnd !== -1 ? globalsCss.slice(idx, blockEnd) : '';
    if (/backdrop-filter\s*:\s*blur\(/i.test(block)) {
      failures.push(
        `apps/web/src/styles/globals.css applies backdrop-filter inside opaque rule "${cls.replace('{', '')}", hurting INP/LCP paint.`,
      );
    }
  }
}

// 2. Next.js config check: optimizePackageImports for lucide-react
const nextConfig = readRel('apps/web/next.config.ts');
if (!nextConfig.includes('optimizePackageImports') || !nextConfig.includes('lucide-react')) {
  failures.push(
    'apps/web/next.config.ts should enable experimental.optimizePackageImports for lucide-react.',
  );
}

// 3. Root dashboard / monitor 1s timer check (timers must live in isolated leaf components or >= 30s)
const techFloor = readRel('apps/web/src/features/dashboard/components/TechFloorMonitor.tsx');
if (/setInterval\([^)]*,\s*1000\s*\)/.test(techFloor)) {
  failures.push(
    'TechFloorMonitor.tsx must not run a 1000ms setInterval; minute-level displays should tick at >= 30_000ms.',
  );
}

for (const dashRel of [
  'apps/web/src/features/dashboard/components/ExecutiveDashboard.tsx',
  'apps/web/src/features/dashboard/components/SelfServiceDashboard.tsx',
]) {
  const src = readRel(dashRel);
  const rootIdx = src.indexOf('export default function ');
  if (rootIdx !== -1) {
    const rootBody = src.slice(rootIdx);
    if (/setInterval\([^)]*,\s*1000\s*\)/.test(rootBody)) {
      failures.push(
        `${dashRel} runs a 1000ms setInterval inside the root dashboard component; isolate live clocks in a memoized leaf component.`,
      );
    }
  }
}

// 4. AppLayout deferred employee search query check
const appLayout = readRel('apps/web/src/layouts/AppLayout.tsx');
const empQueryMatch = appLayout.match(/useGetEmployeesQuery\([\s\S]*?\n\s*\)/);
if (!empQueryMatch || !/skip:\s*!user\s*\|\|/.test(empQueryMatch[0])) {
  failures.push(
    'AppLayout.tsx must defer useGetEmployeesQuery({ per_page: 500 }) until search is opened/active (skip: !user || ...).',
  );
}

// 5. DashboardService Prisma projection check (never pull base64 profileImage blobs in full-table scans)
const dashService = readRel('apps/api/src/modules/reports/application/services/dashboard.service.ts');
const hrEmpFindMany = dashService.match(/this\.prisma\.employee\.findMany\(\{[\s\S]*?take:\s*2000/);
if (hrEmpFindMany && !/\bselect\s*:/.test(hrEmpFindMany[0])) {
  failures.push(
    'dashboard.service.ts getHrDashboard must use explicit Prisma select: on employee.findMany to avoid fetching base64 profileImage blobs.',
  );
}

const report = {
  checkedAt: new Date().toISOString(),
  status: failures.length === 0 ? 'pass' : 'fail',
  failures,
};

console.log(JSON.stringify(report, null, 2));
if (failures.length > 0) {
  process.exit(1);
}
