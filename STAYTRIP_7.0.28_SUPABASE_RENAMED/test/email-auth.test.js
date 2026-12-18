import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

async function start(app, t) {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.db.close(); });
  return `http://127.0.0.1:${app.server.address().port}`;
}
const post = (base, route, body, cookie='') => fetch(`${base}${route}`, {
  method:'POST', headers:{'Content-Type':'application/json', ...(cookie?{cookie}:{})}, body:JSON.stringify(body)
});

test('new account cannot log in until email verification token is consumed once', async t => {
  const sent=[];
  const app=createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-email-verification-123456',emailSender:async message=>{sent.push(message);return true;}});
  const base=await start(app,t);
  const registered=await post(base,'/api/auth/register',{email:'verify@example.com',displayName:'Verify User',password:'long-password-2026'});
  assert.equal(registered.status,201);
  assert.equal((await registered.json()).emailDeliveryConfigured,true);
  assert.equal((await post(base,'/api/auth/login',{email:'verify@example.com',password:'long-password-2026'})).status,403);
  assert.equal(sent.length,1);
  assert.equal(sent[0].purpose,'verify_email');
  const token=sent[0].text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];
  assert.ok(token);
  const stored=app.db.prepare('SELECT token_hash FROM auth_email_tokens').get().token_hash;
  assert.notEqual(stored,token);
  assert.equal((await post(base,'/api/auth/verify-email',{token})).status,200);
  assert.equal((await post(base,'/api/auth/verify-email',{token})).status,400);
  assert.equal((await post(base,'/api/auth/login',{email:'verify@example.com',password:'long-password-2026'})).status,200);
});

test('password reset token is single-use, expires by purpose and revokes prior sessions', async t => {
  const sent=[];
  const app=createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-password-reset-123456',emailSender:async message=>{sent.push(message);return true;}});
  const base=await start(app,t);
  await post(base,'/api/auth/register',{email:'reset@example.com',displayName:'Reset User',password:'old-password-2026'});
  const verifyToken=sent[0].text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];
  assert.equal((await post(base,'/api/auth/verify-email',{token:verifyToken})).status,200);
  const login=await post(base,'/api/auth/login',{email:'reset@example.com',password:'old-password-2026'});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const forgot=await post(base,'/api/auth/forgot-password',{email:'reset@example.com'});
  assert.equal(forgot.status,200);
  const resetMessage=sent.find(message=>message.purpose==='password_reset');
  assert.ok(resetMessage);
  const resetToken=resetMessage.text.match(/mã đặt lại mật khẩu GLOBAL HOME: ([A-Za-z0-9_-]+)/i)?.[1];
  assert.ok(resetToken);
  const reset=await post(base,'/api/auth/reset-password',{token:resetToken,newPassword:'new-password-2026'});
  assert.equal(reset.status,200);
  assert.equal((await fetch(`${base}/api/auth/me`,{headers:{cookie}}).then(r=>r.json())).user,null);
  assert.equal((await post(base,'/api/auth/reset-password',{token:resetToken,newPassword:'another-password-2026'})).status,400);
  assert.equal((await post(base,'/api/auth/login',{email:'reset@example.com',password:'old-password-2026'})).status,401);
  assert.equal((await post(base,'/api/auth/login',{email:'reset@example.com',password:'new-password-2026'})).status,200);
});

test('forgot-password response does not disclose whether an email exists', async t => {
  const app=createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-enumeration-123456',emailSender:async()=>true});
  const base=await start(app,t);
  const unknown=await post(base,'/api/auth/forgot-password',{email:'missing@example.com'}).then(r=>r.json());
  const invalid=await post(base,'/api/auth/forgot-password',{email:'not-an-email'}).then(r=>r.json());
  assert.deepEqual(unknown,invalid);
});


test('production refuses insecure email webhook configuration at startup', async () => {
  assert.throws(() => createApp({dbPath:':memory:',nodeEnv:'production',publicOrigin:'https://globalhome.app',sessionSecret:'prod-session-secret-email-webhook-1234567890',adminEmail:'ops@globalhome.app',adminPassword:'Production-Admin-Password-2026!',trustProxy:true,emailWebhookUrl:'http://mail.globalhome.app/send',emailWebhookSecret:'9fQ!2mZ#7kP4@vH8$uC1&dR5^xA3*wL6'}), /HTTPS/);
});