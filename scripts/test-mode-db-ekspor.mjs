// Uji mode database untuk ekspor/impor DB.
// Regresi 2026-12-29: refactor state bersama (PR #28) ikut mengubah
// literal mode 'sqlite' menjadi 'rt.sqlite' di dbMode(), sedangkan
// halaman Impor/Ekspor DB hanya mengenali mode === 'sqlite', sehingga
// tombol ekspor dan impor file mati di instance SQLite lokal.
// Tes ini memastikan dbMode() mengembalikan 'sqlite' untuk SQLite lokal
// dan ekspor benar-benar menghasilkan file.
// Jalankan: node scripts/test-mode-db-ekspor.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-mode-db-'));
process.env.BELINK_FORCE_SQLITE = '1';
process.env.BELINK_DATA_DIR = tmp;
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;

try {
  const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href);

  assert.equal(db.dbMode(), 'sqlite', "mode SQLite lokal harus 'sqlite'");

  // Kontrak dengan halaman Impor/Ekspor DB: literal yang dicek UI harus
  // sama dengan yang dikembalikan dbMode().
  const page = fs.readFileSync(path.join(repo, 'src/pages/main/database/page.tsx'), 'utf8');
  assert.ok(page.includes("mode === 'sqlite'"), "halaman database harus mengecek mode === 'sqlite'");

  await db.ensureDb();
  const dest = path.join(tmp, 'ekspor.sqlite');
  const size = await db.exportLocalSqlite(dest);
  assert.ok(size > 0 && fs.existsSync(dest), 'ekspor harus menghasilkan file tidak kosong');

  console.log('test-mode-db-ekspor: OK (mode sqlite, ekspor menghasilkan file)');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
