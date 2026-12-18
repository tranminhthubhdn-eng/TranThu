import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CATEGORIES } from '../public/categories.js';

test('mobile home category shortcuts use canonical shared category values', async () => {
  const app = await readFile(new URL('../mobile/App.js', import.meta.url), 'utf8');
  const start = app.indexOf('const HOME_CATEGORIES = [');
  const end = app.indexOf('\n];', start);
  assert.notEqual(start, -1, 'HOME_CATEGORIES must exist');
  assert.notEqual(end, -1, 'HOME_CATEGORIES must close');
  const block = app.slice(start, end);
  const mobileTypes = [...block.matchAll(/type:'([^']+)'/g)].map(match => match[1]);
  assert.equal(mobileTypes.length, 10, 'exactly ten home shortcuts');
  assert.deepEqual(mobileTypes, CATEGORIES.map(category => category.value));
});
