// One-shot health monitor intended for cron/systemd timers or an external scheduler.
const base = String(process.env.API_BASE_URL || '').replace(/\/$/, '');
const alertUrl = String(process.env.ALERT_WEBHOOK_URL || '').trim();
const alertSecret = String(process.env.ALERT_WEBHOOK_SECRET || '').trim();
if (!base || !/^https:\/\//i.test(base)) { console.error('API_BASE_URL must be a production HTTPS origin.'); process.exit(2); }
let failure = '';
try {
  const response = await fetch(new URL('/api/health', base), { redirect: 'error', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'GLOBAL-HOME-health-monitor/1.0' } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok !== true || body.databaseCheck !== 'ok') failure = `Health check failed: HTTP ${response.status}; database=${body.databaseCheck || 'unknown'}`;
  else console.log(JSON.stringify({ ok: true, checkedAt: new Date().toISOString(), version: body.version, uptimeSeconds: body.uptimeSeconds }));
} catch (error) { failure = `Health check network failure: ${error.message}`; }
if (failure) {
  console.error(failure);
  if (alertUrl) {
    const url = new URL(alertUrl);
    if (url.protocol !== 'https:' || url.username || url.password || alertSecret.length < 32) throw new Error('ALERT_WEBHOOK_URL must be HTTPS and ALERT_WEBHOOK_SECRET must contain at least 32 characters.');
    const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json', ...(alertSecret ? { authorization: `Bearer ${alertSecret}` } : {}) }, body: JSON.stringify({ app: 'GLOBAL HOME', severity: 'critical', message: failure, occurredAt: new Date().toISOString() }) });
    if (!response.ok) console.error(`Alert webhook returned HTTP ${response.status}`);
  }
  process.exitCode = 1;
}