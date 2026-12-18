import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createApp } from '../server.js';

const root = path.resolve(import.meta.dirname, '..');
test('restore drill restores a backup to a new path and refuses overwrite', () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'global-home-restore-drill-'));
  const source = path.join(temp, 'source.sqlite');
  const backupDir = path.join(temp, 'backups');
  const app = createApp({ dbPath: source, sessionSecret: 'test-secret-for-restore-drill-1234567890' });
  app.db.close();
  try {
    const backup = spawnSync(process.execPath, [path.join(root, 'scripts', 'backup-db.js')], { cwd: root, env: { ...process.env, DB_PATH: source, BACKUP_DIR: backupDir }, encoding: 'utf8' });
    assert.equal(backup.status, 0, backup.stderr || backup.stdout);
    const backupFile = path.join(backupDir, readdirSync(backupDir).find(x => x.endsWith('.sqlite')));
    const target = path.join(temp, 'restored', 'restore.sqlite');
    const restored = spawnSync(process.execPath, [path.join(root, 'scripts', 'restore-drill.js')], { cwd: root, env: { ...process.env, BACKUP_FILE: backupFile, RESTORE_TARGET: target }, encoding: 'utf8' });
    assert.equal(restored.status, 0, restored.stderr || restored.stdout);
    assert.match(restored.stdout, /"integrity": "ok"/);
    const overwrite = spawnSync(process.execPath, [path.join(root, 'scripts', 'restore-drill.js')], { cwd: root, env: { ...process.env, BACKUP_FILE: backupFile, RESTORE_TARGET: target }, encoding: 'utf8' });
    assert.notEqual(overwrite.status, 0);
    assert.match(overwrite.stderr, /already exists/);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});