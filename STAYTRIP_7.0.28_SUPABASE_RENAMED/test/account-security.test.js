import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, generateTotpCode } from '../server.js';

async function start(app, t) {
  const server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); app.db.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}
const post = (base, route, body, cookie='') => fetch(`${base}${route}`, { method:'POST', headers:{'Content-Type':'application/json', ...(cookie?{cookie}:{})}, body:JSON.stringify(body) });

test('admin recovery codes are one-time, hashed at rest, and replaceable', async t => {
  const password = 'admin-account-password-2026';
  let now = Date.now();
  const app = createApp({dbPath:':memory:',adminEmail:'recovery@example.com',adminPassword:password,sessionSecret:'test-session-secret-for-recovery-codes-123456',now:()=>now});
  const base = await start(app,t);
  const login = await post(base,'/api/auth/login',{email:'recovery@example.com',password});
  assert.equal(login.status,200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const setup = await post(base,'/api/admin/2fa/setup',{password},cookie).then(r=>r.json());
  const verify = await post(base,'/api/admin/2fa/verify',{code:generateTotpCode(setup.secret)},cookie);
  assert.equal(verify.status,200);
  now += 30000;
  const totpLogin = await post(base,'/api/auth/login',{email:'recovery@example.com',password,totpCode:generateTotpCode(setup.secret,now)});
  assert.equal(totpLogin.status,200);
  const adminCookie = totpLogin.headers.get('set-cookie').split(';')[0];
  now += 30000;
  const wrongPw = await post(base,'/api/admin/2fa/recovery-codes',{password:'wrong-password',totpCode:generateTotpCode(setup.secret,now)},adminCookie);
  assert.equal(wrongPw.status,401);
  now += 30000;
  const generated = await post(base,'/api/admin/2fa/recovery-codes',{password,totpCode:generateTotpCode(setup.secret,now)},adminCookie);
  assert.equal(generated.status,200);
  const replayedRecoveryCode = await post(base,'/api/admin/2fa/recovery-codes',{password,totpCode:generateTotpCode(setup.secret,now)},adminCookie);
  assert.equal(replayedRecoveryCode.status,401);
  const {codes} = await generated.json();
  assert.equal(codes.length,8);
  const stored = app.db.prepare('SELECT admin_totp_recovery_hashes FROM users WHERE email=?').get('recovery@example.com').admin_totp_recovery_hashes;
  assert.ok(!stored.includes(codes[0]));
  const recoveryLogin = await post(base,'/api/auth/login',{email:'recovery@example.com',password,recoveryCode:codes[0]});
  assert.equal(recoveryLogin.status,200);
  const reuse = await post(base,'/api/auth/login',{email:'recovery@example.com',password,recoveryCode:codes[0]});
  assert.equal(reuse.status,401);
  const status = await fetch(`${base}/api/admin/2fa/status`,{headers:{cookie:adminCookie}}).then(r=>r.json());
  assert.equal(status.recoveryCodesRemaining,7);
});

test('changing password revokes all existing sessions and permits new password login', async t => {
  const sent=[];
  const app = createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-password-change-123456',emailSender:async message=>{sent.push(message);return true;}});
  const base = await start(app,t);
  const register = await post(base,'/api/auth/register',{email:'change@example.com',displayName:'Change Test',password:'old-password-long-2026'});
  assert.equal(register.status,201);
  const verifyToken=sent[0].text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];
  assert.equal((await post(base,'/api/auth/verify-email',{token:verifyToken})).status,200);
  const login=await post(base,'/api/auth/login',{email:'change@example.com',password:'old-password-long-2026'});
  const oldCookie = login.headers.get('set-cookie').split(';')[0];
  const wrongCurrent = await post(base,'/api/auth/change-password',{currentPassword:'wrong-password',newPassword:'new-password-long-2026'},oldCookie);
  assert.equal(wrongCurrent.status,401);
  const changed = await post(base,'/api/auth/change-password',{currentPassword:'old-password-long-2026',newPassword:'new-password-long-2026'},oldCookie);
  assert.equal(changed.status,200);
  assert.equal((await fetch(`${base}/api/auth/me`,{headers:{cookie:oldCookie}}).then(r=>r.json())).user,null);
  assert.equal((await post(base,'/api/auth/login',{email:'change@example.com',password:'old-password-long-2026'})).status,401);
  assert.equal((await post(base,'/api/auth/login',{email:'change@example.com',password:'new-password-long-2026'})).status,200);
});