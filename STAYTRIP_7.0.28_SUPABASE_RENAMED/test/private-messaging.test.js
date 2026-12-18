import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

async function start(app,t){await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});return `http://127.0.0.1:${app.server.address().port}`;}
const post=(base,path,body,cookie='')=>fetch(`${base}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
const get=(base,path,cookie='')=>fetch(`${base}${path}`,{headers:cookie?{cookie}:{}});
async function register(base,emails,email){const password='private-message-password-2026';const r=await post(base,'/api/auth/register',{email,displayName:email.split('@')[0],password});assert.equal(r.status,201);const token=emails.at(-1).text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];assert.ok(token);assert.equal((await post(base,'/api/auth/verify-email',{token})).status,200);const login=await post(base,'/api/auth/login',{email,password});assert.equal(login.status,200);return {id:Number(login.headers.get('set-cookie').match(/gh_session=/)?0:0),cookie:login.headers.get('set-cookie').split(';')[0]};}

test('0.6.5 private buyer-owner messaging enforces participants and listing rules',async t=>{
 const delivered=[];const app=createApp({dbPath:':memory:',sessionSecret:'test-secret-private-messaging-065-123456789',nodeEnv:'test',emailSender:async m=>{delivered.push(m);return true;}});const base=await start(app,t);
 const owner=await register(base,delivered,'owner065@example.com');const buyer=await register(base,delivered,'buyer065@example.com');const stranger=await register(base,delivered,'stranger065@example.com');
 const ownerId=app.db.prepare("SELECT id FROM users WHERE email='owner065@example.com'").get().id;
 app.db.prepare("INSERT INTO country_policies(country_code,country_name,enabled,reviewer,source_url,reviewed_at,expires_at,policy_version) VALUES('VN','Vietnam',1,'reviewer','https://example.org','2026-01-01','2099-12-31','test')").run();
 const listingId=Number(app.db.prepare("INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,status,is_demo) VALUES(?,? ,?,'apartment','long_rent',500,'USD','VN','Vietnam','Hanoi','approved',0)").run(ownerId,'Owner private listing','A sufficiently long listing description for private messaging tests.').lastInsertRowid);
 assert.equal((await post(base,`/api/listings/${listingId}/conversations`,{message:'I would like to know more about this property.'})).status,401);
 const created=await post(base,`/api/listings/${listingId}/conversations`,{message:'I would like to know more about this property.'},buyer.cookie);assert.equal(created.status,201);const payload=await created.json();
 assert.equal((await post(base,`/api/listings/${listingId}/conversations`,{message:'Please send me more details.'},owner.cookie)).status,400);
 assert.equal((await get(base,'/api/my/conversations',stranger.cookie).then(r=>r.json())).conversations.length,0);
 assert.equal((await get(base,`/api/my/conversations/${payload.conversationId}/messages`,stranger.cookie)).status,404);
 const ownerInbox=await get(base,'/api/my/conversations',owner.cookie).then(r=>r.json());assert.equal(ownerInbox.conversations.length,1);assert.equal(ownerInbox.conversations[0].otherParticipant,'buyer065');
 const reply=await post(base,`/api/my/conversations/${payload.conversationId}`,{message:'Thank you. The property is available for viewing.'},owner.cookie);assert.equal(reply.status,201);
 const thread=await get(base,`/api/my/conversations/${payload.conversationId}/messages`,buyer.cookie).then(r=>r.json());assert.equal(thread.messages.length,2);assert.equal(thread.messages[1].isMine,false);
 const exported=await get(base,'/api/my/privacy/export',buyer.cookie).then(r=>r.json());assert.equal(exported.conversations.length,1);assert.equal(exported.messages.length,2);
 assert.equal((await fetch(`${base}/api/my/conversations/${payload.conversationId}`,{method:'PATCH',headers:{cookie:buyer.cookie}})).status,200);
 assert.equal((await post(base,`/api/my/conversations/${payload.conversationId}`,{message:'This message should not be sent.'},owner.cookie)).status,409);
});