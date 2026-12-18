import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

async function start(app, t) {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.db.close(); });
  return `http://127.0.0.1:${app.server.address().port}`;
}
const post = (base, path, body) => fetch(`${base}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});

 test('verification resend is throttled by email as well as by IP', async t => {
  const sent = [];
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'test-session-secret-for-abuse-controls-123456', emailSender: async m => { sent.push(m); return true; } });
  const base = await start(app, t);
  const email = 'resend-limit@example.com';
  assert.equal((await post(base, '/api/auth/register', { email, displayName: 'Resend Limit', password: 'secure-password-2026' })).status, 201);
  assert.equal((await post(base, '/api/auth/resend-verification', { email })).status, 200);
  assert.equal((await post(base, '/api/auth/resend-verification', { email })).status, 200);
  assert.equal((await post(base, '/api/auth/resend-verification', { email })).status, 429);
  assert.equal(sent.filter(x => x.purpose === 'verify_email').length, 3);
});

test('password recovery requests are throttled per email without revealing account existence', async t => {
  const sent = [];
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'test-session-secret-for-forgot-throttle-123456', emailSender: async m => { sent.push(m); return true; } });
  const base = await start(app, t);
  const email = 'forgot-limit@example.com';
  await post(base, '/api/auth/register', { email, displayName: 'Forgot Limit', password: 'secure-password-2026' });
  const token = sent[0].text.match(/mã xác minh GLOBAL HOME của bạn: ([A-Za-z0-9_-]+)/i)?.[1];
  assert.ok(token);
  assert.equal((await post(base, '/api/auth/verify-email', { token })).status, 200);
  const first = await post(base, '/api/auth/forgot-password', { email });
  const second = await post(base, '/api/auth/forgot-password', { email });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const blocked = await post(base, '/api/auth/forgot-password', { email });
  assert.equal(blocked.status, 429);
  assert.equal(sent.filter(x => x.purpose === 'password_reset').length, 2);
});

test('email verification token guessing is throttled after five attempts', async t => {
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'test-session-secret-for-token-throttle-123456' });
  const base = await start(app, t);
  const token = 'A'.repeat(43);
  for (let i = 0; i < 5; i++) assert.equal((await post(base, '/api/auth/verify-email', { token })).status, 400);
  assert.equal((await post(base, '/api/auth/verify-email', { token })).status, 429);
});