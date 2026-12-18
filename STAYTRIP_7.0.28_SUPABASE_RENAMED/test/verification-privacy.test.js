import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, generateTotpCode } from '../server.js';

async function start(app,t){await new Promise(resolve=>app.server.listen(0,'127.0.1.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});return `http://127.0.1.1:${app.server.address().port}`;}
const post=(base,path,body,cookie='')=>fetch(`${base}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
const del=(base,path,cookie='')=>fetch(`${base}${path}`,{method:'DELETE',headers:{...(cookie?{cookie}:{})}});

test('0.6.4 retains verification access history from 0.6.2 only to owner and permits owner to withdraw pending request',async t=>{
  const sent=[]; let now=Date.now(); const adminPassword='privacy-admin-password-2026';
  const app=createApp({dbPath:':memory:',sessionSecret:'test-secret-global-home-0.6.2-privacy',nodeEnv:'test',adminEmail:'privacy-admin@example.com',adminPassword,now:()=>now,emailSender:async m=>{sent.push(m);return true;}});
  const base=await start(app,t);
  assert.equal((await fetch(`${base}/api/my/verifications/access-log`)).status,401);
  const reg=await post(base,'/api/auth/register',{email:'privacy-owner@example.com',displayName:'Privacy Owner',password:'privacy-owner-password-2026'}); assert.equal(reg.status,201);
  const token=sent[0].text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1]; assert.ok(token);
  assert.equal((await post(base,'/api/auth/verify-email',{token})).status,200);
  const ownerLogin=await post(base,'/api/auth/login',{email:'privacy-owner@example.com',password:'privacy-owner-password-2026'}); assert.equal(ownerLogin.status,200);
  const ownerCookie=ownerLogin.headers.get('set-cookie').split(';')[0];
  const adminLogin0=await post(base,'/api/auth/login',{email:'privacy-admin@example.com',password:adminPassword}); assert.equal(adminLogin0.status,200);
  const adminCookie0=adminLogin0.headers.get('set-cookie').split(';')[0];
  const setup=await post(base,'/api/admin/2fa/setup',{password:adminPassword},adminCookie0).then(r=>r.json());
  assert.match(setup.secret,/^[A-Z2-7]{32}$/);
  assert.equal((await post(base,'/api/admin/2fa/verify',{code:generateTotpCode(setup.secret,now)},adminCookie0)).status,200);
  now+=30000;
  const adminLogin=await post(base,'/api/auth/login',{email:'privacy-admin@example.com',password:adminPassword,totpCode:generateTotpCode(setup.secret,now)}); assert.equal(adminLogin.status,200);
  const adminCookie=adminLogin.headers.get('set-cookie').split(';')[0];
  const submitted=await post(base,'/api/my/verifications',{verificationType:'identity',documentType:'national_id',note:'I can provide original identity evidence during a secure review.'},ownerCookie); assert.equal(submitted.status,201);
  const id=(await submitted.json()).id;
  assert.equal((await del(base,`/api/my/verifications/${id}`)).status,401);
  const queue=await fetch(`${base}/api/admin/verifications`,{headers:{cookie:adminCookie}}); assert.equal(queue.status,200);
  const history=await fetch(`${base}/api/my/verifications/access-log`,{headers:{cookie:ownerCookie}}).then(r=>r.json());
  assert.equal(history.logs.length,1); assert.equal(history.logs[0].action,'admin_viewed'); assert.equal(history.logs[0].actorEmail,'privacy-admin@example.com');
  const forbidden=await fetch(`${base}/api/my/verifications/access-log`,{headers:{cookie:adminCookie}}); assert.equal(forbidden.status,200); // admin sees only own submitted records, not another user's history
  assert.equal((await forbidden.json()).logs.length,0);
  const withdrawn=await del(base,`/api/my/verifications/${id}`,ownerCookie); assert.equal(withdrawn.status,200);
  const mine=await fetch(`${base}/api/my/verifications`,{headers:{cookie:ownerCookie}}).then(r=>r.json());
  assert.equal(mine.requests.length,1); assert.equal(mine.requests[0].status,'withdrawn'); assert.ok(mine.requests[0].withdrawnAt); assert.equal(mine.identityStatus,'unverified');
  assert.equal((await del(base,`/api/my/verifications/${id}`,ownerCookie)).status,404);
  const historyAfterWithdrawal=await fetch(`${base}/api/my/verifications/access-log`,{headers:{cookie:ownerCookie}}).then(r=>r.json()); assert.equal(historyAfterWithdrawal.logs.length,1);
  assert.equal((await post(base,'/api/my/verifications',{verificationType:'identity',documentType:'passport',note:'A new request after withdrawal, with evidence available for review.'},ownerCookie)).status,201);
  assert.equal((await fetch(`${base}/api/health`).then(r=>r.json()).then(x=>x.version)),'7.0.28');
});