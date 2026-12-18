import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, generateTotpCode } from '../server.js';

async function start(app,t){await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});return `http://127.0.0.1:${app.server.address().port}`;}
const post=(base,path,body,cookie='')=>fetch(`${base}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
const get=(base,path,cookie='')=>fetch(`${base}${path}`,{headers:cookie?{cookie}:{}});
const del=(base,path,cookie='')=>fetch(`${base}${path}`,{method:'DELETE',headers:cookie?{cookie}:{}});

async function makeOwner(base,sent,email='privacy063@example.com'){
  const password='privacy-owner-password-2026';
  const reg=await post(base,'/api/auth/register',{email,displayName:'Privacy Owner',password});assert.equal(reg.status,201);
  const token=sent.at(-1).text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];assert.ok(token);
  assert.equal((await post(base,'/api/auth/verify-email',{token})).status,200);
  const login=await post(base,'/api/auth/login',{email,password});assert.equal(login.status,200);
  return {password,cookie:login.headers.get('set-cookie').split(';')[0]};
}

async function makeAdmin(app,base,password,nowRef){
  const login0=await post(base,'/api/auth/login',{email:'privacy-admin063@example.com',password});assert.equal(login0.status,200);
  const cookie0=login0.headers.get('set-cookie').split(';')[0];
  const setup=await post(base,'/api/admin/2fa/setup',{password},cookie0).then(r=>r.json());assert.match(setup.secret,/^[A-Z2-7]{32}$/);
  assert.equal((await post(base,'/api/admin/2fa/verify',{code:generateTotpCode(setup.secret,nowRef.value)},cookie0)).status,200);
  nowRef.value+=30000;
  const login=await post(base,'/api/auth/login',{email:'privacy-admin063@example.com',password,totpCode:generateTotpCode(setup.secret,nowRef.value)});assert.equal(login.status,200);
  return {cookie:login.headers.get('set-cookie').split(';')[0],secret:setup.secret};
}

test('0.6.4 personal data export, retention policy and cancellable 30-day deletion request',async t=>{
  const sent=[];const app=createApp({dbPath:':memory:',sessionSecret:'test-secret-global-home-0.6.4-export',nodeEnv:'test',emailSender:async m=>{sent.push(m);return true;}});const base=await start(app,t);
  assert.equal((await get(base,'/api/my/privacy/export')).status,401);
  const owner=await makeOwner(base,sent);
  const policy=await get(base,'/api/my/privacy/retention',owner.cookie).then(r=>r.json());assert.equal(policy.accountDeletionCoolingOffDays,30);assert.match(policy.verificationAccessLogs,/24 tháng/);
  const exported=await get(base,'/api/my/privacy/export',owner.cookie).then(r=>r.json());assert.equal(exported.format,'GLOBAL_HOME_PERSONAL_DATA_EXPORT_1');assert.equal(exported.profile.email,'privacy063@example.com');assert.ok(Array.isArray(exported.listings));assert.ok(exported.exclusions.some(x=>x.includes('Mật khẩu')));assert.equal(JSON.stringify(exported).includes('password_hash'),false);
  assert.equal((await post(base,'/api/my/privacy/deletion-request',{password:'incorrect-password'},owner.cookie)).status,401);
  const requested=await post(base,'/api/my/privacy/deletion-request',{password:owner.password},owner.cookie);assert.equal(requested.status,201);const payload=await requested.json();assert.ok(new Date(payload.scheduledFor).getTime()-Date.now() <= 30*24*60*60*1000);assert.ok(new Date(payload.scheduledFor).getTime()-Date.now() >= 30*24*60*60*1000-2000);
  const status=await get(base,'/api/my/privacy/deletion-request',owner.cookie).then(r=>r.json());assert.equal(status.request.status,'pending');
  assert.equal((await post(base,'/api/my/privacy/deletion-request',{password:owner.password},owner.cookie)).status,409);
  assert.equal((await del(base,'/api/my/privacy/deletion-request',owner.cookie)).status,200);
  const after=await get(base,'/api/my/privacy/deletion-request',owner.cookie).then(r=>r.json());assert.equal(after.request.status,'cancelled');
});

test('0.6.4 deletion is blocked before 30 days and admin 2FA anonymizes data after due date',async t=>{
  const sent=[];const adminPassword='privacy-admin-password-2026';const nowRef={value:Date.now()};
  const app=createApp({dbPath:':memory:',sessionSecret:'test-secret-global-home-0.6.4-delete',nodeEnv:'test',adminEmail:'privacy-admin063@example.com',adminPassword,now:()=>nowRef.value,emailSender:async m=>{sent.push(m);return true;}});const base=await start(app,t);
  const owner=await makeOwner(base,sent,'privacy-delete063@example.com');
  const ownerId=app.db.prepare('SELECT id FROM users WHERE email=?').get('privacy-delete063@example.com').id;
  const listing=Number(app.db.prepare("INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,status,is_demo) VALUES(?,?,?,?,?,?,?,?,?,?,?,0)").run(ownerId,'Private test home','A private test listing description with enough characters.','house','sale',100000,'USD','US','United States','Austin','approved').lastInsertRowid);
  app.db.prepare('INSERT INTO favorites(user_id,listing_id) VALUES(?,?)').run(ownerId,listing);
  app.db.prepare('INSERT INTO saved_searches(user_id,name,query_json) VALUES(?,?,?)').run(ownerId,'My search','{}');
  app.db.prepare('INSERT INTO reports(listing_id,user_id,reason,details) VALUES(?,?,?,?)').run(listing,ownerId,'other','Private reporter details');
  app.db.prepare("INSERT INTO verification_requests(user_id,verification_type,document_type,applicant_note) VALUES(?,?,?,?)").run(ownerId,'identity','passport','Do not store any document image in MVP.');
  const request=await post(base,'/api/my/privacy/deletion-request',{password:owner.password},owner.cookie);assert.equal(request.status,201);const id=(await request.json()).id;
  const admin=await makeAdmin(app,base,adminPassword,nowRef);
  nowRef.value+=30000;const tooEarly=await post(base,`/api/admin/privacy/deletions/${id}/process`,{totpCode:generateTotpCode(admin.secret,nowRef.value)},admin.cookie);assert.equal(tooEarly.status,409);
  app.db.prepare("UPDATE privacy_deletion_requests SET scheduled_for='2000-01-01T00:00:00.000Z' WHERE id=?").run(id);
  nowRef.value+=30000;
  const done=await post(base,`/api/admin/privacy/deletions/${id}/process`,{totpCode:generateTotpCode(admin.secret,nowRef.value)},admin.cookie);assert.equal(done.status,200);
  const user=app.db.prepare('SELECT email,display_name,session_version,admin_totp_enabled,identity_verification_status FROM users WHERE id=?').get(ownerId);
  assert.match(user.email,/^deleted-user-\d+-[a-f0-9]+@example\.invalid$/);assert.equal(user.display_name,'Tài khoản đã xóa');assert.equal(user.session_version,1);assert.equal(user.admin_totp_enabled,0);assert.equal(user.identity_verification_status,'unverified');
  const listingRow=app.db.prepare('SELECT user_id,status,ownership_verification_status FROM listings WHERE id=?').get(listing);assert.equal(listingRow.user_id,null);assert.equal(listingRow.status,'paused');assert.equal(listingRow.ownership_verification_status,'unverified');assert.equal(app.db.prepare('SELECT title,description,price FROM listings WHERE id=?').get(listing).title,'Tin đã được gỡ theo yêu cầu xóa tài khoản');assert.equal(app.db.prepare('SELECT description FROM listings WHERE id=?').get(listing).description,'');assert.equal(app.db.prepare('SELECT price FROM listings WHERE id=?').get(listing).price,0);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id=?').get(ownerId).n,0);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM saved_searches WHERE user_id=?').get(ownerId).n,0);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM verification_requests WHERE user_id=?').get(ownerId).n,0);
  const report=app.db.prepare('SELECT user_id,details FROM reports WHERE listing_id=?').get(listing);assert.equal(report.user_id,null);assert.equal(report.details,'');
  assert.equal(app.db.prepare("SELECT status FROM privacy_deletion_requests WHERE id=?").get(id).status,'completed');
  assert.equal((await get(base,'/api/my/privacy/export',owner.cookie)).status,401);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM admin_audit_logs WHERE action='privacy_deletion_completed'").get().n,1);
});