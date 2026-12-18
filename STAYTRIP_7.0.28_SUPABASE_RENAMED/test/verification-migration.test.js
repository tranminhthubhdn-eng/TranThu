import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.js';

test('0.6.1 legacy database retains verification data through privacy schema migrations and access log without losing verification rows',t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'global-home-062-'));
  const dbPath=path.join(dir,'legacy.sqlite');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const first=createApp({dbPath,sessionSecret:'migration-test-secret-global-home-062',nodeEnv:'test',adminEmail:'migration-admin@example.com',adminPassword:'migration-admin-password-2026'});
  first.db.prepare("INSERT INTO verification_requests(user_id,verification_type,document_type,applicant_note) VALUES(1,'identity','national_id','legacy verification row')").run();
  first.db.close();
  const legacy=new DatabaseSync(dbPath);
  legacy.exec('DROP INDEX IF EXISTS idx_verification_requests_one_pending; DROP TABLE IF EXISTS verification_access_logs; ALTER TABLE verification_requests DROP COLUMN withdrawn_at; CREATE UNIQUE INDEX idx_verification_requests_one_pending ON verification_requests(user_id,verification_type,IFNULL(listing_id,0)) WHERE status=\'pending\';');
  legacy.close();
  const upgraded=createApp({dbPath,sessionSecret:'migration-test-secret-global-home-062',nodeEnv:'test',adminEmail:'migration-admin@example.com',adminPassword:'migration-admin-password-2026'});
  const columns=upgraded.db.prepare('PRAGMA table_info(verification_requests)').all().map(x=>x.name);
  assert.ok(columns.includes('withdrawn_at'));
  assert.equal(upgraded.db.prepare('SELECT COUNT(*) AS n FROM verification_requests').get().n,1);
  assert.equal(upgraded.db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='verification_access_logs'").get().n,1);
  assert.match(upgraded.db.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_verification_requests_one_pending'").get().sql,/withdrawn_at/);
  upgraded.db.close();
});