import { DatabaseSync } from 'node:sqlite';
import { existsSync, lstatSync, mkdirSync, chmodSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(process.env.DB_PATH || path.join(root, 'data', 'global-home.sqlite'));
const backupDir = path.resolve(process.env.BACKUP_DIR || path.join(root, 'backups'));

function quoteSqlString(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function fail(message) {
  console.error(`GLOBAL HOME backup failed: ${message}`);
  process.exitCode = 1;
}

let db;
let destination = '';
try {
  if (!existsSync(source) || !lstatSync(source).isFile() || lstatSync(source).isSymbolicLink()) {
    throw new Error(`Database file not found or not a regular file: ${source}`);
  }
  if (source === backupDir || backupDir.startsWith(`${source}${path.sep}`)) {
    throw new Error('Backup directory must not be inside the database file path.');
  }
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  try { chmodSync(backupDir, 0o700); } catch { /* Platform may not support POSIX permissions. */ }

  db = new DatabaseSync(source);
  const check = db.prepare('PRAGMA integrity_check').get();
  if (!check || check.integrity_check !== 'ok') throw new Error('Source database failed PRAGMA integrity_check.');

  const stamp = new Date().toISOString().replaceAll(':', '').replaceAll('-', '').replace(/\.\d{3}Z$/, 'Z');
  destination = path.join(backupDir, `global-home-${stamp}-${process.pid}.sqlite`);
  db.exec(`VACUUM INTO ${quoteSqlString(destination)}`);
  db.close();
  db = null;

  const verify = new DatabaseSync(destination, { readOnly: true });
  try {
    const integrity = verify.prepare('PRAGMA integrity_check').get();
    if (!integrity || integrity.integrity_check !== 'ok') throw new Error('Backup database failed PRAGMA integrity_check.');
    const foreignKeyErrors = verify.prepare('PRAGMA foreign_key_check').all();
    if (foreignKeyErrors.length) throw new Error(`Backup database has ${foreignKeyErrors.length} foreign-key violation(s).`);
    const tables = new Set(verify.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
    for (const required of ['users','listings','reports','favorites','saved_searches','promotions','admin_audit_logs','auth_email_tokens','verification_requests','conversations','messages','notifications','conversation_reports','conversation_blocks','reputation_reviews','reputation_review_reports','privacy_deletion_requests']) {
      if (!tables.has(required)) throw new Error(`Backup is missing required table: ${required}`);
    }
    const counts = {
      users: verify.prepare('SELECT COUNT(*) AS n FROM users').get().n,
      listings: verify.prepare('SELECT COUNT(*) AS n FROM listings').get().n,
      reports: verify.prepare('SELECT COUNT(*) AS n FROM reports').get().n
    };
    try { chmodSync(destination, 0o600); } catch { /* Platform may not support POSIX permissions. */ }
    console.log(JSON.stringify({ ok: true, backup: destination, integrity: 'ok', counts }, null, 2));
  } finally {
    verify.close();
  }
} catch (error) {
  if (db) { try { db.close(); } catch { /* Ignore close errors while reporting the original failure. */ } }
  if (destination && existsSync(destination)) { try { unlinkSync(destination); } catch { /* Keep original error. */ } }
  fail(error.message);
}