// Manifest endpoint server route TanStack Start: path, method, gerbang auth
// per handler. Dipakai checker statis + smoke test runtime supaya keduanya
// membaca sumber kebenaran yang sama (file route di src/routes).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Route yang memang publik di Belink (dipertahankan persis dari Next):
// login/logout (anti-CSRF + sesi sendiri), public-settings x2, system.
// Login + setup panel juga publik di sini karena gerbangnya sendiri:
// hanya hidup di domain panel (middleware + cek host di handler),
// setup terkunci permanen setelah akun superadmin panel dibuat.
export const PUBLIC = new Set([
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'GET /api/public-settings',
  'GET /api/public/settings',
  'GET /api/system',
  'POST /api/panel/login',
  'POST /api/panel/setup',
]);

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (e.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

export function listEndpoints() {
  const files = [
    ...walk(path.join(root, 'src/routes/api')),
    ...walk(path.join(root, 'src/routes/assets')),
  ];
  const endpoints = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const m = text.match(/createFileRoute\('([^']+)'\)/);
    if (!m) continue;
    const routePath = m[1];
    // Pisah badan handler per async function METHOD(...)
    const parts = text.split(/async function (GET|POST|PUT|PATCH|DELETE)\(/);
    // parts: [pre, method, body, method, body, ...]
    for (let i = 1; i < parts.length; i += 2) {
      const method = parts[i];
      const body = parts[i + 1] || '';
      const caps = [...body.matchAll(/requireCap\(\s*req\s*,\s*'([^']+)'/g)].map((x) => x[1]);
      const gate = /requirePanel\(\s*req\s*\)/.test(body) || /panelSessionUser\(\s*req\s*\)/.test(body)
        ? { type: 'panel', caps: [] }
        : caps.length
        ? { type: 'cap', caps }
        : /requireUser\(\s*req\s*\)/.test(body)
          ? { type: 'user', caps: [...body.matchAll(/hasCapability\(\s*\w+\s*,\s*'([^']+)'/g)].map((x) => x[1]) }
          : /freshUser\(\s*req\s*\)/.test(body)
            ? { type: 'session', caps: [] }
            : PUBLIC.has(`${method} ${routePath}`)
              ? { type: 'public', caps: [] }
              : { type: 'NONE', caps: [] };
      endpoints.push({ method, path: routePath, gate, file: path.relative(root, file) });
    }
  }
  return endpoints.sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));
}
