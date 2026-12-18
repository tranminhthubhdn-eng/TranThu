import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

async function start(app,t){await new Promise(resolve=>app.server.listen(0,'127.0.1.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});return `http://127.0.1.1:${app.server.address().port}`;}
const post=(base,path,body,cookie='')=>fetch(`${base}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
const get=(base,path,cookie='')=>fetch(`${base}${path}`,{headers:cookie?{cookie}:{}});
const patch=(base,path,body,cookie='')=>fetch(`${base}${path}`,{method:'PATCH',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
async function register(base,delivered,email){const password='reputation-test-password-2026';const r=await post(base,'/api/auth/register',{email,displayName:email.split('@')[0],password});assert.equal(r.status,201);const token=delivered.at(-1).text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];assert.ok(token);assert.equal((await post(base,'/api/auth/verify-email',{token})).status,200);const login=await post(base,'/api/auth/login',{email,password});assert.equal(login.status,200);return login.headers.get('set-cookie').split(';')[0];}

test('0.6.8 requires mutual completion before two-way reviews; reviews are private until approved and reports are moderated',async t=>{
 const delivered=[];const app=createApp({dbPath:':memory:',sessionSecret:'test-secret-reputation-068-123456789',nodeEnv:'test',emailSender:async m=>{delivered.push(m);return true;}});const base=await start(app,t);
 const owner=await register(base,delivered,'owner068@example.com');const buyer=await register(base,delivered,'buyer068@example.com');const outsider=await register(base,delivered,'outsider068@example.com');const admin=await register(base,delivered,'admin068@example.com');
 const ownerId=app.db.prepare("SELECT id FROM users WHERE email='owner068@example.com'").get().id;const buyerId=app.db.prepare("SELECT id FROM users WHERE email='buyer068@example.com'").get().id;
 app.db.prepare("UPDATE users SET role='admin' WHERE email='admin068@example.com'").run();
 app.db.prepare("INSERT INTO country_policies(country_code,country_name,enabled,reviewer,source_url,reviewed_at,expires_at,policy_version) VALUES('VN','Vietnam',1,'reviewer','https://example.org','2026-01-01','2099-12-31','test')").run();
 const listingId=Number(app.db.prepare("INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,status,is_demo) VALUES(?,? ,?,'apartment','long_rent',500,'USD','VN','Vietnam','Hanoi','approved',0)").run(ownerId,'Owner reputation listing','A sufficiently long listing description for reputation tests.').lastInsertRowid);
 const created=await post(base,`/api/listings/${listingId}/conversations`,{message:'I would like to know more about this property.'},buyer);assert.equal(created.status,201);const {conversationId}=await created.json();
 assert.equal((await post(base,`/api/my/conversations/${conversationId}/reviews`,{rating:5,comment:'Great communication and helpful.'},buyer)).status,409);
 const buyerConfirm=await post(base,`/api/my/conversations/${conversationId}/complete`,{},buyer);assert.equal(buyerConfirm.status,200);assert.equal((await buyerConfirm.json()).completed,false);
 const ownerConfirm=await post(base,`/api/my/conversations/${conversationId}/complete`,{},owner);assert.equal(ownerConfirm.status,200);assert.equal((await ownerConfirm.json()).completed,true);
 const contactReview=await post(base,`/api/my/conversations/${conversationId}/reviews`,{rating:5,comment:'Email me at buyer-private@example.net'},buyer);assert.equal(contactReview.status,400);
 const buyerReview=await post(base,`/api/my/conversations/${conversationId}/reviews`,{rating:5,comment:'Great communication and helpful.'},buyer);assert.equal(buyerReview.status,201);const buyerReviewId=(await buyerReview.json()).id;
 assert.equal((await post(base,`/api/my/conversations/${conversationId}/reviews`,{rating:4,comment:'Another review.'},buyer)).status,409);
 assert.equal((await post(base,`/api/my/conversations/${conversationId}/reviews`,{rating:1},outsider)).status,404);
 const publicBefore=await get(base,`/api/users/${ownerId}/reviews`).then(r=>r.json());assert.equal(publicBefore.reviewCount,0);assert.equal(publicBefore.reviews.length,0);
 const ownerReview=await post(base,`/api/my/conversations/${conversationId}/reviews`,{rating:4,comment:'Buyer communicated clearly.'},owner);assert.equal(ownerReview.status,201);
 const adminQueue=await get(base,'/api/admin/reviews?status=pending',admin).then(r=>r.json());assert.equal(adminQueue.reviews.length,2);
 assert.equal((await patch(base,`/api/admin/reviews/${buyerReviewId}`,{status:'approved'},admin)).status,200);
 const publicAfter=await get(base,`/api/users/${ownerId}/reviews`).then(r=>r.json());assert.equal(publicAfter.reviewCount,1);assert.equal(publicAfter.averageRating,5);assert.equal(publicAfter.reviews[0].reviewerName,'buyer068');
 app.db.prepare('UPDATE reputation_reviews SET comment=? WHERE id=?').run('Legacy email old-contact@example.net',buyerReviewId);
 app.db.prepare('UPDATE users SET display_name=? WHERE id=?').run('0901 234 567',buyerId);
 const legacySafe=await get(base,`/api/users/${ownerId}/reviews`).then(r=>r.json());assert.equal(legacySafe.reviews[0].comment,'Nhận xét đã được ẩn vì có thể chứa thông tin liên hệ.');assert.equal(legacySafe.reviews[0].reviewerName,'Người dùng');
 const report=await post(base,`/api/my/reviews/${buyerReviewId}/report`,{reason:'Review is misleading',details:'The statement does not match our conversation.'},owner);assert.equal(report.status,201);
 assert.equal((await post(base,`/api/my/reviews/${buyerReviewId}/report`,{reason:'Again'},owner)).status,409);
 assert.equal((await get(base,'/api/admin/review-reports',admin).then(r=>r.json())).reports.length,1);
 const reportId=(await get(base,'/api/admin/review-reports',admin).then(r=>r.json())).reports[0].id;
 assert.equal((await patch(base,`/api/admin/review-reports/${reportId}`,{status:'reviewed'},admin)).status,200);
 assert.equal((await get(base,'/api/admin/review-reports',admin).then(r=>r.json())).reports.length,0);
 const exported=await get(base,'/api/my/privacy/export',buyer).then(r=>r.json());assert.equal(exported.reputationReviews.length,2);assert.ok(exported.reputationReviews.some(review=>review.rating===5));
 const health=await get(base,'/api/health').then(r=>r.json());assert.equal(health.version,'7.0.28');assert.ok(health.capabilities.includes('two-way-reputation-reviews'));
});