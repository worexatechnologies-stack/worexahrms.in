#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), '..');

const checks = [
  'apps/api/.env',
  'apps/web/.env.local',
  '.env.example',
  'apps/api/.env.example',
  'apps/web/.env.example',
];

let missing = 0;
for (const rel of checks) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) {
    console.error(`[check-env] Missing: ${rel}`);
    missing++;
  } else {
    console.log(`[check-env] OK: ${rel}`);
  }
}

if (missing > 0) process.exit(1);
