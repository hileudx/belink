#!/usr/bin/env node
// Checker tahap 2: (1) setiap rujukan /api/... di UI punya server route;
// (2) setiap handler punya gerbang auth (capability/user/sesi) atau masuk
// daftar publik eksplisit Belink. Satu endpoint lupa gerbang = gagal.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { listEndpoints, root } from './endpoint-manifest.mjs';

const endpoints = listEndpoints();
let failed = 0;

for (const e of endpoints) {
  if (e.gate.type === 'NONE') {
    failed++;
    console.error(`TANPA GERBANG  ${e.method} ${e.path}  (${e.file})`);
  }
}

// Rujukan UI
function walk(dir, out = []) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(full);
  }
  return out;
}
const routeSegs = [...new Set(endpoints.map((e) => e.path))].map((p) => p.split('/').filter(Boolean));
const refs = new Map();
for (const dir of ['src/pages', 'src/components', 'src/lib/client']) {
  for (const file of walk(path.join(root, dir))) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\/api\/[A-Za-z0-9_./${}()?=+&%-]*/g)) {
      const raw = m[0].replace(/[).]+$/, '');
      if (raw === '/api' || raw === '/api/') continue;
      if (!refs.has(raw)) refs.set(raw, new Set());
      refs.get(raw).add(path.relative(root, file));
    }
  }
}
for (const [raw, files] of [...refs.entries()].sort()) {
  const p = raw.split('?')[0].split('#')[0].replace(/\/+$/, '');
  const prefixOnly = raw.split('?')[0].endsWith('/') && p.length > '/api'.length;
  const segs = p.split('/').filter(Boolean).map((s) => ({ text: s, template: s.includes('${') }));
  const ok = routeSegs.some((r) => {
    if (prefixOnly) return segs.every((s, i) => r[i] === s.text);
    if (r.length !== segs.length) return false;
    return r.every((seg, i) => (seg.startsWith('$') ? segs[i].template : !segs[i].template && seg === segs[i].text));
  });
  if (!ok) {
    failed++;
    console.error(`HILANG  ${p}  dirujuk oleh: ${[...files].join(', ')}`);
  }
}

const byGate = {};
for (const e of endpoints) byGate[e.gate.type] = (byGate[e.gate.type] || 0) + 1;
console.log(
  `check-endpoints: ${refs.size} rujukan /api unik, ${new Set(endpoints.map((e) => e.path)).size} route, ` +
  `${endpoints.length} handler, gerbang ${JSON.stringify(byGate)}, ${failed} masalah.`,
);
if (failed) process.exit(1);
