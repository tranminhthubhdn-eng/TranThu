// Safe GET-only load probe. Run only against systems you own or are authorized to test.
const base = String(process.env.API_BASE_URL || '').replace(/\/$/, '');
const endpoint = process.env.LOAD_PATH || '/api/health';
const requests = Math.max(1, Math.min(10000, Number(process.env.LOAD_REQUESTS || 100)));
const concurrency = Math.max(1, Math.min(200, Number(process.env.LOAD_CONCURRENCY || 10)));
const timeoutMs = Math.max(1000, Math.min(30000, Number(process.env.LOAD_TIMEOUT_MS || 10000)));
let baseUrl;
try { baseUrl = new URL(base); } catch { baseUrl = null; }
if (!baseUrl || !['http:','https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password || baseUrl.pathname !== '/' || baseUrl.search || baseUrl.hash || !endpoint.startsWith('/') || endpoint.startsWith('//')) {
  console.error('Set API_BASE_URL to a clean authorized HTTP(S) origin. LOAD_PATH must be a same-origin path.');
  process.exit(2);
}
const targetUrl = new URL(endpoint, baseUrl);
if (targetUrl.origin !== baseUrl.origin) { console.error('LOAD_PATH must remain on API_BASE_URL origin.'); process.exit(2); }
const samples = [];
let next = 0, failed = 0, status5xx = 0;
async function worker() {
  while (true) {
    const index = next++;
    if (index >= requests) return;
    const started = performance.now();
    try {
      const response = await fetch(targetUrl, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'GLOBAL-HOME-load-probe/1.0' } });
      await response.arrayBuffer();
      samples.push({ ms: performance.now() - started, status: response.status });
      if (!response.ok) failed++;
      if (response.status >= 500) status5xx++;
    } catch (error) { failed++; samples.push({ ms: performance.now() - started, status: 0, error: error.name || 'network' }); }
  }
}
const start = performance.now();
await Promise.all(Array.from({ length: Math.min(concurrency, requests) }, worker));
const durationMs = performance.now() - start;
const sorted = samples.map(x => x.ms).sort((a,b) => a-b);
const percentile = p => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] || 0;
const result = { target: targetUrl.origin, path: endpoint, requests, concurrency, durationMs: Math.round(durationMs), throughputRps: Number((requests / (durationMs / 1000)).toFixed(2)), failures: failed, http5xx: status5xx, latencyMs: { p50: Math.round(percentile(.50)), p95: Math.round(percentile(.95)), p99: Math.round(percentile(.99)), max: Math.round(sorted.at(-1) || 0) } };
console.log(JSON.stringify(result, null, 2));
if (failed) process.exitCode = 1;