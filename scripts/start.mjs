// Start produksi TanStack Start + Nitro, pengganti
// scripts/start-standalone.mjs era Next: baca .env di root repo
// (tanpa menimpa env yang sudah diset PM2/shell, kecuali PORT yang
// sepenuhnya dari .env), default
// BELINK_DATA_DIR=<repo>/data, lalu jalankan .output/server/index.mjs
// sebagai child dan teruskan SIGINT/SIGTERM agar shutdown bersih
// Nitro (hook shutdown/close: cron berhenti, NAT remote mati) jalan.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function loadEnvFile(file) {
  const parsed = {};
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return parsed; }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let value = m[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
      value = value.slice(1, -1);
    parsed[m[1]] = value;
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
  return parsed;
}
const envFile = loadEnvFile(path.join(root, '.env'));

const env = {
  ...process.env,
  HOSTNAME: process.env.HOSTNAME || '0.0.0.0',
  // Port sepenuhnya dari .env (menang atas PORT warisan PM2/shell
  // lama); bila .env tidak mengisi PORT, default 3000.
  PORT: envFile.PORT || '3000',
  BELINK_DATA_DIR: process.env.BELINK_DATA_DIR || path.join(root, 'data'),
};
const child = spawn(process.execPath, [path.join(root, '.output', 'server', 'index.mjs')], {
  cwd: root,
  env,
  stdio: 'inherit',
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
