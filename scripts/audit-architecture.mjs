#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), '..');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === '.next') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(ent.name) && !ent.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

function extractSpecs(file) {
  const txt = fs.readFileSync(file, 'utf8');
  const specs = [];
  const re = /(?:from|import)\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(txt))) {
    specs.push(m[1] || m[2]);
  }
  return specs;
}

function resolveFileImport(fromFile, spec, webSrc) {
  let candidate;
  if (spec.startsWith('@/') && webSrc) {
    candidate = path.join(webSrc, spec.slice(2));
  } else if (spec.startsWith('.')) {
    candidate = path.resolve(path.dirname(fromFile), spec);
  } else {
    return null;
  }
  const probe = [
    candidate,
    candidate + '.ts',
    candidate + '.tsx',
    path.join(candidate, 'index.ts'),
    path.join(candidate, 'index.tsx'),
  ];
  for (const p of probe) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return path.resolve(p);
  }
  return null;
}

function detectCycles(files, webSrc = null) {
  const fileSet = new Set(files);
  const graph = new Map();
  for (const f of files) {
    const edges = [];
    for (const spec of extractSpecs(f)) {
      const target = resolveFileImport(f, spec, webSrc);
      if (target && fileSet.has(target)) edges.push(target);
    }
    graph.set(f, edges);
  }

  const state = new Map();
  const cycles = [];
  const stack = [];
  function dfs(u) {
    state.set(u, 1);
    stack.push(u);
    for (const v of graph.get(u) || []) {
      const st = state.get(v) || 0;
      if (st === 1) {
        const idx = stack.indexOf(v);
        cycles.push(stack.slice(idx).concat(v).map((p) => path.relative(root, p)));
      } else if (st === 0) {
        dfs(v);
      }
    }
    stack.pop();
    state.set(u, 2);
  }

  for (const f of files) {
    if (!state.get(f)) dfs(f);
  }
  return { nodeCount: files.length, cycles };
}

const apiFiles = walk(path.join(root, 'apps/api/src'));
const webSrc = path.join(root, 'apps/web/src');
const webFiles = walk(webSrc);
const pkgFiles = walk(path.join(root, 'packages'));

const apiCycles = detectCycles(apiFiles);
const webCycles = detectCycles(webFiles, webSrc);
const pkgCycles = detectCycles(pkgFiles);

const violations = [];

for (const f of webFiles) {
  const rel = path.relative(root, f);
  for (const s of extractSpecs(f)) {
    if (s.includes('@prisma/client') || s.includes('apps/api')) {
      violations.push(`Web DB/API boundary violation in ${rel}: ${s}`);
    }
  }
}

for (const f of apiFiles) {
  const rel = path.relative(root, f);
  const specs = extractSpecs(f);
  if (rel.includes('/algorithms/')) {
    for (const s of specs) {
      if (
        s.includes('@prisma') ||
        s.includes('@nestjs') ||
        s.includes('prisma.service') ||
        s.includes('/infrastructure/') ||
        s.includes('/presentation/')
      ) {
        violations.push(`Pure algorithm violation in ${rel}: ${s}`);
      }
    }
  }
  if (rel.includes('/domain/')) {
    for (const s of specs) {
      if (
        s.includes('@prisma') ||
        s.includes('prisma.service') ||
        s.includes('@nestjs/common') ||
        s.includes('express')
      ) {
        violations.push(`Domain layer violation in ${rel}: ${s}`);
      }
    }
  }
  if (rel.includes('/presentation/')) {
    for (const s of specs) {
      if (s.includes('@prisma') || s.includes('prisma.service')) {
        violations.push(`Presentation layer DB leak in ${rel}: ${s}`);
      }
    }
  }
}

for (const f of pkgFiles) {
  const rel = path.relative(root, f);
  for (const s of extractSpecs(f)) {
    if (
      s.includes('@prisma') ||
      s.includes('@nestjs') ||
      s === 'react' ||
      s === 'next' ||
      s.includes('apps/')
    ) {
      violations.push(`Shared package leak in ${rel}: ${s}`);
    }
  }
}

if (fs.existsSync(path.join(webSrc, 'views'))) {
  violations.push('Legacy flat apps/web/src/views directory still exists');
}

const report = {
  apiGraph: { files: apiCycles.nodeCount, cycles: apiCycles.cycles },
  webGraph: { files: webCycles.nodeCount, cycles: webCycles.cycles },
  pkgGraph: { files: pkgCycles.nodeCount, cycles: pkgCycles.cycles },
  violations,
};

console.log(JSON.stringify(report, null, 2));

if (
  apiCycles.cycles.length ||
  webCycles.cycles.length ||
  pkgCycles.cycles.length ||
  violations.length
) {
  process.exit(1);
}
