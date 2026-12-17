#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), '..');

const steps = [
  ['npm', ['run', 'build']],
  ['npm', ['run', 'test', '--workspace=@hrms/api']],
  ['npm', ['run', 'typecheck', '--workspace=@hrms/web']],
  ['node', ['scripts/audit-architecture.mjs']],
  ['node', ['scripts/audit-performance.mjs']],
];

for (const [cmd, args] of steps) {
  console.log(`\n[verify-build] Running: ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { stdio: 'inherit', cwd: root });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

console.log('\n[verify-build] All build, test, typecheck, and architecture checks passed.');
