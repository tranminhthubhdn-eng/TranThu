import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('public recommendations are rate-limited before database and optional AI provider work', async () => {
  const source = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  const route = source.slice(source.indexOf("pathname === '/api/recommendations'"), source.indexOf("pathname === '/api/integrations/status'"));
  assert.match(route, /rateLimit\(req,\s*'public-recommendations',\s*30,\s*60\s*\*\s*1000\)/);
  assert.ok(route.indexOf('rateLimit(') < route.indexOf('db.prepare('));
  assert.ok(route.indexOf('rateLimit(') < route.indexOf('callConfiguredProvider('));
});

test('public user reviews are rate-limited before database reads', async () => {
  const source = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  const start = source.indexOf("if(req.method==='GET' && publicReviewsMatch)");
  assert.notEqual(start, -1);
  const route = source.slice(start, source.indexOf("const reviewReportMatch", start));
  assert.match(route, /rateLimit\(req,'public-user-reviews',120,60\*1000\)/);
  assert.ok(route.indexOf('rateLimit(') < route.indexOf('db.prepare('));
});