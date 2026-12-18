import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.js';

const root = path.resolve(import.meta.dirname, '..');

test('backup utility creates and verifies a consistent SQLite snapshot', () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'global-home-backup-'));
  const dbPath = path.join(temp, 'source.sqlite');
  const backupDir = path.join(temp, 'backups');
  const app = createApp({ dbPath, sessionSecret: 'test-secret-for-backup-test-1234567890' });
  app.db.close();
  try {
    const run = spawnSync(process.execPath, [path.join(root, 'scripts', 'backup-db.js')], {
      cwd: root,
      env: { ...process.env, DB_PATH: dbPath, BACKUP_DIR: backupDir },
      encoding: 'utf8'
    });
    assert.equal(run.status, 0, run.stderr || run.stdout);
    const files = readdirSync(backupDir).filter(name => name.endsWith('.sqlite'));
    assert.equal(files.length, 1);
    const backupPath = path.join(backupDir, files[0]);
    assert.ok(existsSync(backupPath));
    const backup = new DatabaseSync(backupPath, { readOnly: true });
    try {
      assert.equal(backup.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      for (const table of ['listings','conversations','messages','notifications','reputation_reviews','reputation_review_reports','privacy_deletion_requests']) {
        assert.ok(backup.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table), `missing backup table ${table}`);
      }
      assert.deepEqual(backup.prepare('PRAGMA foreign_key_check').all(), []);
      assert.ok(backup.prepare('SELECT COUNT(*) AS n FROM listings').get().n >= 1);
    } finally { backup.close(); }
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test('backup utility refuses to run when the source database is missing', () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'global-home-backup-missing-'));
  try {
    const run = spawnSync(process.execPath, [path.join(root, 'scripts', 'backup-db.js')], {
      cwd: root,
      env: { ...process.env, DB_PATH: path.join(temp, 'missing.sqlite'), BACKUP_DIR: path.join(temp, 'backups') },
      encoding: 'utf8'
    });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Database file not found/);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});