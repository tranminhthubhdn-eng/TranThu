import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, generateTotpCode } from '../server.js';

async function start(app,t){await new Promise(resolve=>app.server.listen(0,'127.0.1.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});return `http://127.0.1.1:${app.server.address().port}`;}
const request=(base,path,body,cookie='')=>fetch(`${base}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});

test('GLOBAL HOME 0.6.1 verification workflow requires fresh administrator 2FA',async t=>{
  const emails=[];
  let fakeNow=Date.now();
  const adminPassword='long-admin-password-2026';
  const app=createApp({dbPath:':memory:',sessionSecret:'test-secret-for-verification-workflow-0.6.1',nodeEnv:'test',adminEmail:'verify-admin@example.com',adminPassword,now:()=>fakeNow,emailSender:async message=>{emails.push(message);return true;}});
  const base=await start(app,t);
  assert.equal((await fetch(`${base}/api/my/verifications`)).status,401);
  const registration=await request(base,'/api/auth/register',{email:'owner-verify@example.com',displayName:'Property Owner',password:'long-user-password-2026'});
  assert.equal(registration.status,201);
  const token=emails[0].text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];
  assert.ok(token);
  assert.equal((await request(base,'/api/auth/verify-email',{token})).status,200);
  const login=await request(base,'/api/auth/login',{email:'owner-verify@example.com',password:'long-user-password-2026'});
  assert.equal(login.status,200);
  const userCookie=login.headers.get('set-cookie').split(';')[0];
  const initialAdminLogin=await request(base,'/api/auth/login',{email:'verify-admin@example.com',password:adminPassword});
  assert.equal(initialAdminLogin.status,200);
  const initialAdminCookie=initialAdminLogin.headers.get('set-cookie').split(';')[0];
  const setup=await request(base,'/api/admin/2fa/setup',{password:adminPassword},initialAdminCookie).then(r=>r.json());
  assert.match(setup.secret,/^[A-Z2-7]{32}$/);
  const enable2fa=await request(base,'/api/admin/2fa/verify',{code:generateTotpCode(setup.secret,fakeNow)},initialAdminCookie);
  assert.equal(enable2fa.status,200);
  fakeNow+=30000;
  const adminLogin=await request(base,'/api/auth/login',{email:'verify-admin@example.com',password:adminPassword,totpCode:generateTotpCode(setup.secret,fakeNow)});
  assert.equal(adminLogin.status,200);
  const adminCookie=adminLogin.headers.get('set-cookie').split(';')[0];
  const adminOnly=await fetch(`${base}/api/admin/verifications`,{headers:{cookie:userCookie}});
  assert.equal(adminOnly.status,403);

  // A failed status update must roll back the newly inserted verification request.
  app.db.exec("CREATE TRIGGER force_identity_status_failure BEFORE UPDATE OF identity_verification_status ON users WHEN NEW.identity_verification_status='pending' BEGIN SELECT RAISE(ABORT,'forced identity status failure'); END;");
  const failedIdentity=await request(base,'/api/my/verifications',{verificationType:'identity',documentType:'national_id',note:'I can present original identity evidence for secure review.'},userCookie);
  assert.equal(failedIdentity.status,500);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM verification_requests WHERE user_id=(SELECT id FROM users WHERE email='owner-verify@example.com')").get().n,0);
  assert.equal(app.db.prepare("SELECT identity_verification_status FROM users WHERE email='owner-verify@example.com'").get().identity_verification_status,'unverified');
  app.db.exec('DROP TRIGGER force_identity_status_failure;');
  const identity=await request(base,'/api/my/verifications',{verificationType:'identity',documentType:'national_id',note:'I can present original identity evidence for secure review.'},userCookie);
  assert.equal(identity.status,201);
  const duplicateIdentity=await request(base,'/api/my/verifications',{verificationType:'identity',documentType:'passport'},userCookie);
  assert.equal(duplicateIdentity.status,409);
  let mine=await fetch(`${base}/api/my/verifications`,{headers:{cookie:userCookie}}).then(r=>r.json());
  assert.equal(mine.identityStatus,'pending');
  assert.equal(mine.requests.length,1);
  assert.equal(mine.requests[0].documentType,'national_id');

  let queue=await fetch(`${base}/api/admin/verifications`,{headers:{cookie:adminCookie}}).then(r=>r.json());
  assert.equal(queue.requests.length,1);
  const approveWithoutEvidenceNote=await fetch(`${base}/api/admin/verifications/${identityId(queue.requests[0])}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved',adminNote:'ok'})});
  assert.equal(approveWithoutEvidenceNote.status,400);
  const approveWithout2fa=await fetch(`${base}/api/admin/verifications/${queue.requests[0].id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved',adminNote:'Original identity document inspected in person.'})});
  assert.equal(approveWithout2fa.status,401);
  const wrongStepUp=await fetch(`${base}/api/admin/verifications/${queue.requests[0].id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved',adminNote:'Original identity document inspected in person.',totpCode:'000000'})});
  assert.equal(wrongStepUp.status,401);
  fakeNow+=30000;
  const approvalCode=generateTotpCode(setup.secret,fakeNow);
  // The decision, identity status, audit record and TOTP consumption must commit together.
  app.db.exec("CREATE TRIGGER force_verification_audit_failure BEFORE INSERT ON admin_audit_logs WHEN NEW.action='verification_approved' BEGIN SELECT RAISE(ABORT,'forced audit failure'); END;");
  const failedApproval=await fetch(`${base}/api/admin/verifications/${queue.requests[0].id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved',adminNote:'Original identity document inspected in person.',totpCode:approvalCode})});
  assert.equal(failedApproval.status,500);
  assert.equal(app.db.prepare('SELECT status FROM verification_requests WHERE id=?').get(queue.requests[0].id).status,'pending');
  assert.equal(app.db.prepare("SELECT identity_verification_status FROM users WHERE email='owner-verify@example.com'").get().identity_verification_status,'pending');
  app.db.exec('DROP TRIGGER force_verification_audit_failure;');
  const approveIdentity=await fetch(`${base}/api/admin/verifications/${queue.requests[0].id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved',adminNote:'Original identity document inspected in person.',totpCode:approvalCode})});
  assert.equal(approveIdentity.status,200);
  const replayIdentity=await fetch(`${base}/api/admin/verifications/${queue.requests[0].id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved',adminNote:'Trying to replay the same authenticator code.',totpCode:generateTotpCode(setup.secret,fakeNow)})});
  assert.equal(replayIdentity.status,404);
  mine=await fetch(`${base}/api/my/verifications`,{headers:{cookie:userCookie}}).then(r=>r.json());
  assert.equal(mine.identityStatus,'verified');

  const country=await request(base,'/api/admin/countries',{countryCode:'VN',countryName:'Vietnam',enabled:true,reviewer:'Test reviewer',sourceUrl:'https://example.org/legal',reviewedAt:'2026-01-01',expiresAt:'2099-12-31',policyVersion:'test-v1'},adminCookie);
  assert.equal(country.status,200);
  const listing=await request(base,'/api/listings',{title:'Verification test apartment',description:'A sufficiently long test description for a real apartment listing.',type:'apartment',deal:'long_rent',price:500,currency:'USD',countryCode:'VN',countryName:'Vietnam',city:'Can Tho',area:'Ninh Kieu',bedrooms:2,areaSqm:55,originalLanguage:'en'},userCookie);
  assert.equal(listing.status,201);
  const listingId=(await listing.json()).listing.id;
  const ownership=await request(base,'/api/my/verifications',{verificationType:'ownership',listingId,documentType:'land_certificate',note:'I can present the original ownership certificate for review.'},userCookie);
  assert.equal(ownership.status,201);
  const ownershipQueue=await fetch(`${base}/api/admin/verifications`,{headers:{cookie:adminCookie}}).then(r=>r.json());
  const ownershipRequest=ownershipQueue.requests.find(x=>x.verificationType==='ownership');
  assert.ok(ownershipRequest);
  const approveOwnership=await fetch(`${base}/api/admin/verifications/${ownershipRequest.id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved',adminNote:'Original property title and identity matched in secure review.',totpCode:generateTotpCode(setup.secret,fakeNow)})});
  assert.equal(approveOwnership.status,401);
  fakeNow+=30000;
  const approveOwnershipFresh=await fetch(`${base}/api/admin/verifications/${ownershipRequest.id}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved',adminNote:'Original property title and identity matched in secure review.',totpCode:generateTotpCode(setup.secret,fakeNow)})});
  assert.equal(approveOwnershipFresh.status,200);
  const approveListing=await fetch(`${base}/api/admin/listings/${listingId}`,{method:'PATCH',headers:{'Content-Type':'application/json',cookie:adminCookie},body:JSON.stringify({status:'approved'})});
  assert.equal(approveListing.status,200);
  const publicListings=await fetch(`${base}/api/listings?q=Verification%20test`).then(r=>r.json());
  const publicListing=publicListings.listings.find(x=>x.id===listingId);
  assert.equal(publicListing.ownershipVerificationStatus,'verified');
  assert.equal(publicListing.agentAuthorizationStatus,'unverified');

  const badType=await request(base,'/api/my/verifications',{verificationType:'phone',documentType:'national_id'},userCookie);
  assert.equal(badType.status,400);
  const audit=await fetch(`${base}/api/admin/audit?limit=20`,{headers:{cookie:adminCookie}}).then(r=>r.json());
  assert.ok(audit.logs.some(x=>x.action==='verification_approved'));
  assert.equal((await fetch(`${base}/api/health`).then(r=>r.json())).version,'7.0.28');
});
function identityId(row){return row.id;}