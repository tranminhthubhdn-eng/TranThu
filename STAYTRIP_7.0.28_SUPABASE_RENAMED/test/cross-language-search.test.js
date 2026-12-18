import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';
import { expandCrossLanguageSearch } from '../lib/cross-language-search.js';

async function listen(app, t) {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.db.close(); });
  return `http://127.0.0.1:${app.server.address().port}`;
}

test('offline vocabulary expands common property queries across languages', () => {
  const vi = expandCrossLanguageSearch('căn hộ');
  assert.ok(vi.expandedTokens.includes('wohnung'));
  assert.ok(vi.expandedTokens.includes('apartment'));
  assert.ok(vi.sqlTerms.includes('公寓'));
  const russian = expandCrossLanguageSearch('квартира');
  assert.ok(russian.sqlTerms.includes('КВАРТИРА'));
  const ja = expandCrossLanguageSearch('アパート');
  assert.ok(ja.expandedTokens.includes('apartamento'));
  assert.ok(ja.expandedTokens.includes('căn hộ') === false);
  assert.ok(ja.concepts >= 1);
  assert.equal(expandCrossLanguageSearch('rent').concepts, 1);
});

test('Vietnamese and German apartment queries can find English/Vietnamese demo listings', async t => {
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'cross-language-search-session-secret-123456' });
  const base = await listen(app, t);
  for (const query of ['căn hộ', 'Wohnung', 'apartamento', '公寓']) {
    const response = await fetch(`${base}/api/listings?q=${encodeURIComponent(query)}`);
    assert.equal(response.status, 200, query);
    const data = await response.json();
    assert.equal(data.search.crossLanguage, true);
    assert.ok(data.listings.some(item => item.type === 'apartment'), `no apartment match for ${query}`);
  }
});

test('Vietnamese villa query matches English-language villa listing without changing source data', async t => {
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'cross-language-villa-session-secret-123456' });
  const base = await listen(app, t);
  const before = app.db.prepare("SELECT title,description,original_language FROM listings WHERE title LIKE 'Villa sample%' LIMIT 1").get();
  const response = await fetch(`${base}/api/listings?q=${encodeURIComponent('biệt thự')}`);
  const data = await response.json();
  assert.ok(data.listings.some(item => item.title === before.title));
  const after = app.db.prepare("SELECT title,description,original_language FROM listings WHERE title LIKE 'Villa sample%' LIMIT 1").get();
  assert.deepEqual(after, before);
});