import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.js';

test('0.6.2 database migrates to 0.6.4 privacy deletion queue and startup retention cleanup',t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'global-home-063-'));
  const dbPath=path.join(dir,'legacy.sqlite');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const now=Date.now();
  const first=createApp({dbPath,sessionSecret:'migration-test-secret-global-home-063',nodeEnv:'test',adminEmail:'privacy-migration-admin@example.com',adminPassword:'privacy-migration-admin-password-2026',now:()=>now});
  const adminId=first.db.prepare("SELECT id FROM users WHERE email='privacy-migration-admin@example.com'").get().id;
  const requestId=Number(first.db.prepare("INSERT INTO verification_requests(user_id,verification_type,document_type,applicant_note) VALUES(?,?,?,?)").run(adminId,'identity','national_id','legacy row').lastInsertRowid);
  first.db.prepare("INSERT INTO verification_access_logs(verification_request_id,actor_user_id,action,created_at) VALUES(?,?,?,datetime('now','-25 months'))").run(requestId,adminId,'admin_viewed');
  first.db.prepare('INSERT INTO auth_email_tokens(user_id,purpose,token_hash,expires_at) VALUES(?,?,?,?)').run(adminId,'verify_email','old-expired-token-hash',now-31*24*60*60*1000);
  first.db.close();
  const legacy=new DatabaseSync(dbPath);legacy.exec('DROP TABLE IF EXISTS privacy_deletion_requests;');legacy.close();
  const upgraded=createApp({dbPath,sessionSecret:'migration-test-secret-global-home-063',nodeEnv:'test',adminEmail:'privacy-migration-admin@example.com',adminPassword:'privacy-migration-admin-password-2026',now:()=>now});
  assert.equal(upgraded.db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='privacy_deletion_requests'").get().n,1);
  assert.equal(upgraded.db.prepare('SELECT COUNT(*) AS n FROM verification_requests').get().n,1);
  assert.equal(upgraded.db.prepare('SELECT COUNT(*) AS n FROM verification_access_logs').get().n,0);
  assert.equal(upgraded.db.prepare("SELECT COUNT(*) AS n FROM auth_email_tokens WHERE token_hash='old-expired-token-hash'").get().n,0);
  upgraded.db.close();
});