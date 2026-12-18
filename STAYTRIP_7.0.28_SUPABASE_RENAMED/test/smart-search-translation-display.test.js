import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server.js';

async function listen(app, t) {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.db.close(); });
  return `http://127.0.0.1:${app.server.address().port}`;
}

test('multi-word property search matches separate terms and returns relevance metadata', async t => {
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'test-smart-search-session-secret-123456' });
  const base = await listen(app, t);
  const response = await fetch(`${base}/api/listings?q=${encodeURIComponent('Villa Chiang Mai')}`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.search.mode, 'weighted-keyword-relevance');
  assert.deepEqual(data.search.tokens, ['villa', 'chiang', 'mai']);
  assert.ok(data.listings.some(item => item.title === 'Villa sample for short stays'));
  assert.ok(data.listings.every(item => item.relevanceScore > 0));
});

test('listing detail keeps original text visible and renders translation separately', async () => {
  const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(source, /listing-original-content/);
  assert.match(source, /listing-translated-content/);
  assert.match(source, /translatedBlock\.hidden=false/);
  assert.match(source, /translatedTitle\.textContent/);
  assert.match(source, /translatedDescription\.textContent/);
  assert.doesNotMatch(source, /title\.textContent=parts\[0\]/);
  assert.doesNotMatch(source, /description\.textContent=parts\.slice/);
});