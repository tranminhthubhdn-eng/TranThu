import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, generateTotpCode } from '../server.js';
import { mkdtemp, rm, stat, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const productionConfig = {
  dbPath: ':memory:',
  nodeEnv: 'production',
  sessionSecret: '7Vq!3zN#8pL2@xR5$wK9&cF1^mT6*eB4',
  publicOrigin: 'https://globalhome.app',
  adminEmail: 'ops@globalhome.app',
  adminPassword: 'Production-Admin-Password-2026!',
  emailWebhookUrl: 'https://mailer.globalhome.app/send',
  emailWebhookSecret: '9fQ!2mZ#7kP4@vH8$uC1&dR5^xA3*wL6',
  trustProxy: true
};

function cookieFrom(response) {
  return response.headers.get('set-cookie').split(';')[0];
}

test('production startup rejects unsafe placeholders and missing release dependencies', () => {
  assert.throws(() => createApp({ ...productionConfig, sessionSecret: 'replace-with-a-long-random-secret-at-least-32-characters' }), /SESSION_SECRET/);
  assert.throws(() => createApp({ ...productionConfig, sessionSecret: 'x'.repeat(48) }), /SESSION_SECRET/);
  assert.throws(() => createApp({ ...productionConfig, adminEmail: 'admin@example.com' }), /ADMIN_EMAIL/);
  assert.throws(() => createApp({ ...productionConfig, emailWebhookUrl: '', emailWebhookSecret: '' }), /email webhook/);
  assert.throws(() => createApp({ ...productionConfig, trustProxy: false }), /TRUST_PROXY/);
  assert.throws(() => createApp({ ...productionConfig, emailWebhookUrl: 'http://mailer.globalhome.app/send' }), /HTTPS/);
});

test('production admin APIs require TOTP enrollment and one-time fresh codes', async t => {
  let now = 1_800_000_000_000;
  const app = createApp({ ...productionConfig, now: () => now });
  const server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const origin = { Origin: productionConfig.publicOrigin };
  t.after(async () => { await new Promise(resolve => server.close(resolve)); app.db.close(); });

  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...origin },
    body: JSON.stringify({ email: productionConfig.adminEmail, password: productionConfig.adminPassword })
  });
  assert.equal(login.status, 200);
  let cookie = cookieFrom(login);

  const status = await fetch(`${base}/api/admin/2fa/status`, { headers: { cookie } }).then(r => r.json());
  assert.equal(status.required, true);
  assert.equal(status.enabled, false);
  const health = await fetch(`${base}/api/health`).then(r => r.json());
  assert.ok(health.capabilities.includes('mandatory-production-admin-totp'));
  assert.ok(health.capabilities.includes('public-review-contact-sanitization'));

  const locked = await fetch(`${base}/api/admin/stats`, { headers: { cookie } });
  assert.equal(locked.status, 403);
  assert.equal((await locked.json()).code, 'ADMIN_2FA_REQUIRED');

  const setup = await fetch(`${base}/api/admin/2fa/setup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', cookie, ...origin },
    body: JSON.stringify({ password: productionConfig.adminPassword })
  }).then(r => r.json());
  assert.ok(setup.secret);

  const enrollmentCode = generateTotpCode(setup.secret, now);
  const verify = await fetch(`${base}/api/admin/2fa/verify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', cookie, ...origin },
    body: JSON.stringify({ code: enrollmentCode })
  });
  assert.equal(verify.status, 200);

  const replayedEnrollmentCode = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...origin },
    body: JSON.stringify({ email: productionConfig.adminEmail, password: productionConfig.adminPassword, totpCode: enrollmentCode })
  });
  assert.equal(replayedEnrollmentCode.status, 401);

  now += 30_000;
  const freshCode = generateTotpCode(setup.secret, now);
  const freshLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...origin },
    body: JSON.stringify({ email: productionConfig.adminEmail, password: productionConfig.adminPassword, totpCode: freshCode })
  });
  assert.equal(freshLogin.status, 200);
  cookie = cookieFrom(freshLogin);

  const unlocked = await fetch(`${base}/api/admin/stats`, { headers: { cookie } });
  assert.equal(unlocked.status, 200);
  const stats = await unlocked.json();
  assert.equal(stats.users, 1);
});


test('production SQLite storage permissions are restricted and symlink database paths are rejected', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'global-home-prod-permissions-'));
  try {
    const dbPath = path.join(directory, 'data', 'global-home.sqlite');
    const app = createApp({ ...productionConfig, dbPath });
    const dirInfo = await stat(path.dirname(dbPath));
    const fileInfo = await stat(dbPath);
    assert.equal(dirInfo.mode & 0o777, 0o700);
    assert.equal(fileInfo.mode & 0o777, 0o600);
    app.db.close();
    const linkPath = path.join(directory, 'linked.sqlite');
    await symlink(dbPath, linkPath);
    assert.throws(() => createApp({ ...productionConfig, dbPath: linkPath }), /symlink/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('trusted reverse-proxy X-Real-IP separates rate-limit buckets', async t => {
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'test-session-secret-for-proxy-ip-tests-2026', trustProxy: true });
  const server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); app.db.close(); });
  let last;
  for (let i = 0; i < 121; i++) last = await fetch(`${base}/api/listings`, { headers: { 'X-Real-IP': '198.51.100.10' } });
  assert.equal(last.status, 429);
  const otherClient = await fetch(`${base}/api/listings`, { headers: { 'X-Real-IP': '198.51.100.11' } });
  assert.equal(otherClient.status, 200);
});