import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

async function start(app,t){await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});return `http://127.0.0.1:${app.server.address().port}`;}
const post=(base,path,body,cookie='')=>fetch(`${base}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
const get=(base,path,cookie='')=>fetch(`${base}${path}`,{headers:cookie?{cookie}:{}});
async function register(base,delivered,email){const password='conversation-safety-password-2026';const r=await post(base,'/api/auth/register',{email,displayName:email.split('@')[0],password});assert.equal(r.status,201);const token=delivered.at(-1).text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];assert.ok(token);assert.equal((await post(base,'/api/auth/verify-email',{token})).status,200);const login=await post(base,'/api/auth/login',{email,password});assert.equal(login.status,200);return login.headers.get('set-cookie').split(';')[0];}

test('0.6.6 conversation reports are participant-only, rate-limited, and admin-reviewable; block prevents future contact',async t=>{
 const delivered=[];const app=createApp({dbPath:':memory:',sessionSecret:'test-secret-conversation-safety-066-123456789',nodeEnv:'test',emailSender:async m=>{delivered.push(m);return true;}});const base=await start(app,t);
 const owner=await register(base,delivered,'owner066@example.com');const buyer=await register(base,delivered,'buyer066@example.com');const stranger=await register(base,delivered,'stranger066@example.com');const admin=await register(base,delivered,'admin066@example.com');
 const ownerId=app.db.prepare("SELECT id FROM users WHERE email='owner066@example.com'").get().id;
 app.db.prepare("UPDATE users SET role='admin' WHERE email='admin066@example.com'").run();
 app.db.prepare("INSERT INTO country_policies(country_code,country_name,enabled,reviewer,source_url,reviewed_at,expires_at,policy_version) VALUES('VN','Vietnam',1,'reviewer','https://example.org','2026-01-01','2099-12-31','test')").run();
 const listingId=Number(app.db.prepare("INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,status,is_demo) VALUES(?,? ,?,'apartment','long_rent',500,'USD','VN','Vietnam','Hanoi','approved',0)").run(ownerId,'Owner safety listing','A sufficiently long listing description for conversation safety tests.').lastInsertRowid);
 // If notification persistence fails, the conversation and first message must roll back together.
 app.db.exec("CREATE TRIGGER force_notification_failure BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'forced notification failure'); END;");
 const failedCreate=await post(base,`/api/listings/${listingId}/conversations`,{message:'I would like to know more about this property.'},buyer);assert.equal(failedCreate.status,500);
 assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM conversations').get().n,0);assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,0);
 app.db.exec('DROP TRIGGER force_notification_failure;');
 const created=await post(base,`/api/listings/${listingId}/conversations`,{message:'I would like to know more about this property.'},buyer);assert.equal(created.status,201);const {conversationId,messageId}=await created.json();
 // A failed notification for a later message must not leave an unacknowledged message in the thread.
 const beforeMessageCount=app.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE conversation_id=?').get(conversationId).n;
 app.db.exec("CREATE TRIGGER force_notification_failure BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'forced notification failure'); END;");
 const failedSend=await post(base,`/api/my/conversations/${conversationId}`,{message:'A follow-up message that should roll back.'},owner);assert.equal(failedSend.status,500);
 assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE conversation_id=?').get(conversationId).n,beforeMessageCount);
 app.db.exec('DROP TRIGGER force_notification_failure;');
 const successfulSend=await post(base,`/api/my/conversations/${conversationId}`,{message:'A follow-up message after the notification issue is cleared.'},owner);assert.equal(successfulSend.status,201);
 const report=await post(base,`/api/my/conversations/${conversationId}/report`,{reason:'Harassment',details:'Repeated unwanted messages',messageId},buyer);assert.equal(report.status,201);
 assert.equal((await post(base,`/api/my/conversations/${conversationId}/report`,{reason:'Harassment',messageId},stranger)).status,404);
 const queue=await get(base,'/api/admin/conversation-reports',admin);assert.equal(queue.status,200);const reportItems=(await queue.json()).reports;assert.equal(reportItems.length,1);assert.equal(reportItems[0].messageBody,'I would like to know more about this property.');
 assert.equal((await fetch(`${base}/api/admin/conversation-reports/${reportItems[0].id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:admin},body:JSON.stringify({status:'reviewed'})})).status,200);
 assert.equal((await get(base,'/api/admin/conversation-reports',admin).then(r=>r.json())).reports.length,0);
 // Reports without a messageId used to bypass the table's UNIQUE constraint because NULLs are distinct in SQLite.
 const noMessageReport=await post(base,`/api/my/conversations/${conversationId}/report`,{reason:'Spam',details:'Repeated unsolicited promotion'},buyer);assert.equal(noMessageReport.status,201);
 const duplicateNoMessageReport=await post(base,`/api/my/conversations/${conversationId}/report`,{reason:'Spam',details:'Repeated unsolicited promotion again'},buyer);assert.equal(duplicateNoMessageReport.status,409);
 const noMessageQueue=(await get(base,'/api/admin/conversation-reports',admin).then(r=>r.json())).reports;assert.equal(noMessageQueue.length,1);assert.equal(noMessageQueue[0].messageId,null);
 assert.equal((await fetch(`${base}/api/admin/conversation-reports/${noMessageQueue[0].id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:admin},body:JSON.stringify({status:'reviewed'})})).status,200);
 assert.equal((await get(base,'/api/admin/conversation-reports',admin).then(r=>r.json())).reports.length,0);
 const block=await post(base,`/api/my/conversations/${conversationId}/block`,{},buyer);assert.equal(block.status,200);
 assert.equal((await post(base,`/api/my/conversations/${conversationId}`,{message:'Trying to contact again.'},owner)).status,409);
 assert.equal((await post(base,`/api/listings/${listingId}/conversations`,{message:'I want to contact the owner again.'},owner)).status,400); // owner cannot contact self
 // A fresh listing by the same owner is also blocked for this buyer.
 const secondListing=Number(app.db.prepare("INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,status,is_demo) VALUES(?,? ,?,'apartment','long_rent',500,'USD','VN','Vietnam','Hanoi','approved',0)").run(ownerId,'Second owner listing','A sufficiently long listing description for the second safety test.').lastInsertRowid);
 assert.equal((await post(base,`/api/listings/${secondListing}/conversations`,{message:'I want to contact this owner again.'},buyer)).status,403);
 const exported=await get(base,'/api/my/privacy/export',buyer).then(r=>r.json());assert.equal(exported.conversationReports.length,2);assert.equal(exported.conversationBlocks.length,1);
});