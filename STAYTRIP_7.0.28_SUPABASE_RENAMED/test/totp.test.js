import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, generateTotpCode } from '../server.js';

test('administrator TOTP enrollment encrypts secret and requires second factor at login', async t => {
  const password = 'unique-admin-password-2026';
  const sessionSecret = 'test-session-secret-that-is-long-enough-for-totp';
  let now = Date.now();
  const app = createApp({ dbPath: ':memory:', adminEmail: 'admin-totp@example.com', adminPassword: password, sessionSecret, now: () => now });
  const server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); app.db.close(); });

  const login = await fetch(`${base}/api/auth/login`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'admin-totp@example.com',password}) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const status = await fetch(`${base}/api/admin/2fa/status`, { headers:{cookie} }).then(r=>r.json());
  assert.equal(status.enabled, false);

  const badSetup = await fetch(`${base}/api/admin/2fa/setup`, { method:'POST', headers:{'Content-Type':'application/json',cookie}, body:JSON.stringify({password:'wrong-password'}) });
  assert.equal(badSetup.status,401);
  const setupResponse = await fetch(`${base}/api/admin/2fa/setup`, { method:'POST', headers:{'Content-Type':'application/json',cookie}, body:JSON.stringify({password}) });
  assert.equal(setupResponse.status,200);
  const setup = await setupResponse.json();
  assert.match(setup.secret,/^[A-Z2-7]{32}$/);
  assert.match(setup.otpauthUri,/otpauth:\/\/totp\//);
  const storedBefore = app.db.prepare('SELECT admin_totp_pending_enc FROM users WHERE email=?').get('admin-totp@example.com').admin_totp_pending_enc;
  assert.ok(storedBefore && !storedBefore.includes(setup.secret));

  const invalidVerify = await fetch(`${base}/api/admin/2fa/verify`, { method:'POST', headers:{'Content-Type':'application/json',cookie}, body:JSON.stringify({code:'000000'}) });
  assert.equal(invalidVerify.status,400);
  const code = generateTotpCode(setup.secret, now);
  const verify = await fetch(`${base}/api/admin/2fa/verify`, { method:'POST', headers:{'Content-Type':'application/json',cookie}, body:JSON.stringify({code}) });
  assert.equal(verify.status,200);
  assert.equal((await verify.json()).enabled,true);
  const stored = app.db.prepare('SELECT admin_totp_secret_enc,admin_totp_enabled FROM users WHERE email=?').get('admin-totp@example.com');
  assert.equal(stored.admin_totp_enabled,1);
  assert.ok(stored.admin_totp_secret_enc && !stored.admin_totp_secret_enc.includes(setup.secret));
  assert.equal((await fetch(`${base}/api/auth/me`,{headers:{cookie}}).then(r=>r.json())).user,null);

  const withoutCode = await fetch(`${base}/api/auth/login`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'admin-totp@example.com',password}) });
  assert.equal(withoutCode.status,401);
  const wrongCode = await fetch(`${base}/api/auth/login`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'admin-totp@example.com',password,totpCode:'123456'}) });
  assert.equal(wrongCode.status,401);
  now += 30000;
  const correctCode = generateTotpCode(setup.secret, now);
  const secondFactorLogin = await fetch(`${base}/api/auth/login`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'admin-totp@example.com',password,totpCode:correctCode}) });
  assert.equal(secondFactorLogin.status,200);
  const replayLogin = await fetch(`${base}/api/auth/login`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'admin-totp@example.com',password,totpCode:correctCode}) });
  assert.equal(replayLogin.status,401);
});