import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, lstatSync, chmodSync, mkdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';

const backup = path.resolve(process.env.BACKUP_FILE || '');
const target = path.resolve(process.env.RESTORE_TARGET || '');
const requiredTables = ['users','listings','reports','favorites','saved_searches','promotions','admin_audit_logs','auth_email_tokens','verification_requests','conversations','messages','notifications','conversation_reports','conversation_blocks','reputation_reviews','reputation_review_reports','privacy_deletion_requests'];
let copied = false;
function assertRegularFile(file, label) {
  if (!file || !existsSync(file)) throw new Error(`${label} does not exist.`);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} must be a regular non-symlink file.`);
}
try {
  if (!process.env.BACKUP_FILE || !process.env.RESTORE_TARGET) throw new Error('Set BACKUP_FILE and RESTORE_TARGET. The restore target must be a new path.');
  assertRegularFile(backup, 'Backup file');
  if (backup === target) throw new Error('Restore target must differ from backup file.');
  if (existsSync(target)) throw new Error('Restore target already exists; refusing to overwrite data.');
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  copyFileSync(backup, target, 1); // COPYFILE_EXCL: never overwrite an existing database.
  copied = true;
  try { chmodSync(target, 0o600); } catch { /* Windows may not support POSIX modes. */ }
  const db = new DatabaseSync(target, { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
    if (integrity !== 'ok') throw new Error(`Restored database integrity_check returned ${integrity || 'no result'}.`);
    const fk = db.prepare('PRAGMA foreign_key_check').all();
    if (fk.length) throw new Error(`Restored database has ${fk.length} foreign-key violation(s).`);
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x => x.name));
    const missing = requiredTables.filter(name => !tables.has(name));
    if (missing.length) throw new Error(`Restored database missing tables: ${missing.join(', ')}`);
    const counts = Object.fromEntries(['users','listings','bookings','payment_intents'].filter(t => tables.has(t)).map(t => [t, db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n]));
    console.log(JSON.stringify({ ok: true, backup, restoredTo: target, integrity, foreignKeyViolations: 0, counts }, null, 2));
  } finally { db.close(); }
} catch (error) {
  if (copied && existsSync(target)) { try { unlinkSync(target); } catch { /* Preserve the original error. */ } }
  console.error(`GLOBAL HOME restore drill failed: ${error.message}`);
  process.exitCode = 1;
}