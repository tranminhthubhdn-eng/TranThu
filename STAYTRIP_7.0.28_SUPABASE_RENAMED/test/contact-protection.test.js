import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, containsPublicContactDetails } from '../server.js';

async function start(app, t) {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.db.close(); });
  return `http://127.0.0.1:${app.server.address().port}`;
}

test('public contact detector blocks phone, email, URLs and messaging identifiers', () => {
  assert.equal(containsPublicContactDetails('Liên hệ 0901 234 567'), true);
  assert.equal(containsPublicContactDetails('Gửi thư: host@example.com'), true);
  assert.equal(containsPublicContactDetails('Xem thêm https://example.com'), true);
  assert.equal(containsPublicContactDetails('Nhắn Zalo để biết thêm'), true);
  assert.equal(containsPublicContactDetails('Căn hộ 2 phòng ngủ, diện tích 68 m2, giá 2.5 tỷ'), false);
  assert.equal(containsPublicContactDetails('Nhà gần trường học, xem nhà trực tiếp'), false);
  assert.equal(containsPublicContactDetails('owner name 0901 234 567'), true);
});

test('public listing search endpoint throttles high-frequency scraping', async t => {
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'test-session-secret-for-contact-protection-123456' });
  const base = await start(app, t);
  let last;
  for (let i = 0; i < 121; i++) last = await fetch(`${base}/api/listings`);
  assert.equal(last.status, 429);
  const body = await last.json();
  assert.equal(body.code, 'SEARCH_RATE_LIMIT');
});

test('public listing detail endpoint has a separate scraping limit', async t => {
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'test-session-secret-for-contact-protection-123456' });
  const base = await start(app, t);
  app.db.prepare(`INSERT INTO listings(title,description,type,deal,price,currency,country_code,country_name,city,status,is_demo)
    VALUES('Demo apartment','A sufficiently long demo description for detail lookup','apartment','sale',100000,'USD','US','United States','Austin','approved',1)`).run();
  app.db.prepare('UPDATE listings SET description=? WHERE id=1').run('Contact owner at old-owner@example.com');
  const first = await fetch(`${base}/api/listings/1`);
  const publicBody = await first.json();
  assert.equal(publicBody.listing.description.includes('old-owner@example.com'), false);
  assert.match(publicBody.listing.title, /đang được ẩn/);
  app.db.prepare('UPDATE listings SET description=?,city=? WHERE id=1').run('A clean description with enough text for public display.','Contact 0901 234 567');
  const cityLeak=await fetch(`${base}/api/listings/1`).then(r=>r.json());
  assert.equal(cityLeak.listing.city,'Vị trí đang được rà soát');
  let last = first;
  for (let i = 1; i < 181; i++) last = await fetch(`${base}/api/listings/1`);
  assert.equal(last.status, 429);
  const body = await last.json();
  assert.equal(body.code, 'DETAIL_RATE_LIMIT');
});


test('registration rejects contact details in public display names', async t => {
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'test-session-secret-for-contact-protection-123456' });
  const base = await start(app, t);
  const response = await fetch(`${base}/api/auth/register`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'contact-name@example.net',displayName:'0901 234 567',password:'long-contact-name-password'}) });
  assert.equal(response.status,400);
});