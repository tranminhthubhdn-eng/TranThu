import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

async function start(app,t){await new Promise(resolve=>app.server.listen(0,'127.0.1.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});return `http://127.0.1.1:${app.server.address().port}`;}
const post=(base,path,body,cookie='')=>fetch(`${base}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
const get=(base,path,cookie='')=>fetch(`${base}${path}`,{headers:cookie?{cookie}:{}});
async function register(base,delivered,email){const password='notification-test-password-2026';const r=await post(base,'/api/auth/register',{email,displayName:email.split('@')[0],password});assert.equal(r.status,201);const token=delivered.at(-1).text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];assert.ok(token);assert.equal((await post(base,'/api/auth/verify-email',{token})).status,200);const login=await post(base,'/api/auth/login',{email,password});assert.equal(login.status,200);return login.headers.get('set-cookie').split(';')[0];}

test('0.6.7 creates private in-app notifications for new messages, counts unread, and enforces read ownership',async t=>{
 const delivered=[];const app=createApp({dbPath:':memory:',sessionSecret:'test-secret-notifications-067-123456789',nodeEnv:'test',emailSender:async m=>{delivered.push(m);return true;}});const base=await start(app,t);
 const owner=await register(base,delivered,'owner067@example.com');const buyer=await register(base,delivered,'buyer067@example.com');const stranger=await register(base,delivered,'stranger067@example.com');
 const ownerId=app.db.prepare("SELECT id FROM users WHERE email='owner067@example.com'").get().id;
 app.db.prepare("INSERT INTO country_policies(country_code,country_name,enabled,reviewer,source_url,reviewed_at,expires_at,policy_version) VALUES('VN','Vietnam',1,'reviewer','https://example.org','2026-01-01','2099-12-31','test')").run();
 const listingId=Number(app.db.prepare("INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,status,is_demo) VALUES(?,? ,?,'apartment','long_rent',500,'USD','VN','Vietnam','Hanoi','approved',0)").run(ownerId,'Owner notification listing','A sufficiently long listing description for notification tests.').lastInsertRowid);
 const created=await post(base,`/api/listings/${listingId}/conversations`,{message:'I would like to know more about this property.'},buyer);assert.equal(created.status,201);const {conversationId}=await created.json();
 let inbox=await get(base,'/api/my/notifications',owner).then(r=>r.json());assert.equal(inbox.unreadCount,1);assert.equal(inbox.notifications[0].title,'Bạn có tin nhắn hỏi về tin đăng');assert.equal((await get(base,'/api/my/notifications',buyer).then(r=>r.json())).unreadCount,0);
 assert.equal((await post(base,`/api/my/notifications/${inbox.notifications[0].id}/read`,{},stranger)).status,404);
 const reply=await post(base,`/api/my/conversations/${conversationId}`,{message:'Yes, the apartment is still available.'},owner);assert.equal(reply.status,201);
 inbox=await get(base,'/api/my/notifications',buyer).then(r=>r.json());assert.equal(inbox.unreadCount,1);assert.equal(inbox.notifications[0].body,'Yes, the apartment is still available.');
 assert.equal((await post(base,`/api/my/notifications/${inbox.notifications[0].id}/read`,{},buyer)).status,200);
 inbox=await get(base,'/api/my/notifications',buyer).then(r=>r.json());assert.equal(inbox.unreadCount,0);assert.ok(inbox.notifications[0].readAt);
 const exported=await get(base,'/api/my/privacy/export',buyer).then(r=>r.json());assert.equal(exported.notifications.length,1);assert.equal(exported.notifications[0].title,'Bạn có tin nhắn mới');
 const health=await get(base,'/api/health').then(r=>r.json());assert.equal(health.version,'7.0.28');assert.ok(health.capabilities.includes('in-app-notifications'));
});