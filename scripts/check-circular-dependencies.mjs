#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), '..');

const res = spawnSync(process.execPath, [path.join(root, 'scripts/audit-architecture.mjs')], {
  stdio: 'inherit',
  cwd: root,
});

process.exit(res.status ?? 1);
