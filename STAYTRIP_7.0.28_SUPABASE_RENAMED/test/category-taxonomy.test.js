import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { CATEGORIES, CATEGORY_LABELS, CATEGORY_TYPE_GROUPS, LISTING_TYPE_VALUES, categoryLabel, canonicalCategoryForType, listingMatchesCategory, listingTypesForCategory } from '../public/categories.js';
import { LANGUAGE_OPTIONS } from '../public/i18n.js';

test('GLOBAL HOME exposes exactly the approved ten categories in the agreed order', () => {
  assert.deepEqual(CATEGORIES.map(item => item.value), [
    'room', 'property_home', 'hotel', 'restaurant', 'office_space',
    'resort_villa', 'homestay', 'transport_ticket', 'travel_company', 'tour_cruise'
  ]);
  assert.equal(CATEGORIES.length, 10);
  assert.equal(CATEGORIES[0].vi, 'Nhà trọ');
  for (const category of CATEGORIES) {
    assert.ok(category.image.startsWith('/category-assets/'));
    assert.match(category.image, /^\/category-assets\/Cat_\d{2}\.png$/);
    assert.ok(existsSync(new URL(`../public${category.image}`, import.meta.url)));
    assert.equal(existsSync(new URL(`../${category.image.slice(1)}`, import.meta.url)), false, 'category images must not be duplicated at project root');
  }
  assert.equal(CATEGORIES.some(item => /dorm|ký túc/i.test(`${item.value} ${item.vi} ${item.en}`)), false);
  assert.equal(CATEGORIES.some(item => /tourist|khu du lịch/i.test(`${item.value} ${item.vi} ${item.en}`)), false);
});

test('grouped categories continue to include existing listing subtypes', () => {
  assert.deepEqual(listingTypesForCategory('property_home'), ['property_home', 'apartment', 'serviced_apartment', 'house']);
  assert.deepEqual(listingTypesForCategory('hotel'), ['hotel', 'hostel']);
  assert.deepEqual(listingTypesForCategory('office_space'), ['office_space', 'commercial_space']);
  assert.deepEqual(listingTypesForCategory('resort_villa'), ['resort_villa', 'resort', 'villa']);
  assert.equal(listingMatchesCategory('serviced_apartment', 'property_home'), true);
  assert.equal(listingMatchesCategory('villa', 'resort_villa'), true);
  assert.equal(listingMatchesCategory('resort', 'resort_villa'), true);
  assert.equal(canonicalCategoryForType('villa'), 'resort_villa');
  assert.equal(canonicalCategoryForType('serviced_apartment'), 'property_home');
  assert.equal(canonicalCategoryForType('house'), 'property_home');
  assert.equal(canonicalCategoryForType('hostel'), 'hotel');
  assert.equal(canonicalCategoryForType('commercial_space'), 'office_space');
  assert.equal(canonicalCategoryForType('land'), ''); // archived only; not a current category
});

test('all ten categories are valid listing types and labels use existing translations where available', () => {
  for (const category of CATEGORIES) assert.ok(LISTING_TYPE_VALUES.includes(category.value));
  assert.equal(categoryLabel('room', {}, 'de'), 'Mietzimmer');
  assert.equal(categoryLabel('room', {}, 'vi'), 'Nhà trọ');
  assert.equal(categoryLabel('restaurant', {}, 'en'), 'Restaurants');
  assert.equal(categoryLabel('resort', {}, 'en'), 'Resorts & villas');
  assert.equal(categoryLabel('land', {}, 'vi'), 'Đất đai');
});


test('all ten category labels are complete in all 26 selectable languages', () => {
  assert.equal(Object.keys(CATEGORY_LABELS).length, 26);
  assert.deepEqual(Object.keys(CATEGORY_LABELS).sort(), LANGUAGE_OPTIONS.map(({code})=>code).sort());
  for (const {code} of LANGUAGE_OPTIONS) {
    assert.equal(CATEGORY_LABELS[code].length, CATEGORIES.length, `${code} category count`);
    for (const [index, category] of CATEGORIES.entries()) {
      const label = CATEGORY_LABELS[code][index];
      assert.equal(typeof label, 'string', `${code}.${category.value}`);
      assert.ok(label.trim().length > 0, `${code}.${category.value} is empty`);
      assert.equal(categoryLabel(category.value, {}, code), label, `${code}.${category.value} lookup`);
    }
  }
  assert.equal(categoryLabel('room', {}, 'af'), 'Huurkamers');
  assert.equal(categoryLabel('tour_cruise', {}, 'bg'), 'Турове и круизи');
});

test('Web, iOS and Android use the same shared category label resolver', async () => {
  const { readFile } = await import('node:fs/promises');
  const [web, mobile] = await Promise.all([
    readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/App.js', import.meta.url), 'utf8')
  ]);
  assert.match(web, /import \{ CATEGORIES, categoryLabel, canonicalCategoryForType \} from '\.\/categories\.js'/);
  assert.match(mobile, /import \{CATEGORIES, categoryLabel\} from '\.\.\/public\/categories\.js'/);
  assert.match(web, /categoryLabel\(type, activeTranslations\(\), state\.language\)/);
  assert.match(mobile, /categoryLabel\(x,T,language\)/);
});

test('public category filters include legacy apartment and villa/resort records', async t => {
  const { createApp } = await import('../server.js');
  const app = createApp({ dbPath: ':memory:', sessionSecret: 'category-taxonomy-test-session-secret-123456' });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.db.close(); });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  for (const category of CATEGORIES) {
    const imageResponse = await fetch(`${base}${category.image}`);
    assert.equal(imageResponse.status, 200, `${category.value} image asset`);
    assert.match(imageResponse.headers.get('content-type') || '', /image\/png/);
  }
  const apartment = app.db.prepare(`INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,status,is_demo) VALUES(NULL,? ,?,'serviced_apartment','long_rent',500,'USD','VN','Vietnam','Can Tho','approved',1)`).run('Legacy serviced apartment category test','A sufficiently long legacy serviced apartment description for category filter test.');
  const apartmentResponse = await fetch(`${base}/api/listings?type=property_home`);
  const apartmentData = await apartmentResponse.json();
  assert.equal(apartmentResponse.status, 200);
  assert.ok(apartmentData.listings.some(item => item.id === Number(apartment.lastInsertRowid)));
  const resortResponse = await fetch(`${base}/api/listings?type=resort_villa`);
  const resortData = await resortResponse.json();
  assert.equal(resortResponse.status, 200);
  assert.ok(resortData.listings.some(item => item.type === 'villa'));
});
test('all ten category images are rendered in Web and native category selectors', async () => {
  const { readFile } = await import('node:fs/promises');
  const [webHtml, webJs, mobile] = await Promise.all([
    readFile(new URL('../public/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/App.js', import.meta.url), 'utf8')
  ]);
  assert.match(webHtml, /id="categoryGrid"/);
  assert.match(webJs, /function renderCategoryGrid\(\)/);
  assert.match(webJs, /image\.src = category\.image/);
  assert.match(webJs, /renderCategoryGrid\(\);/);
  assert.match(mobile, /require\('\.\.\/public\/category-assets\/Cat_01\.png'\)/);
  assert.equal((mobile.match(/require\('\.\.\/public\/category-assets\/Cat_\d{2}\.png'\)/g) || []).length, 10);
  assert.equal(CATEGORIES.filter(category => existsSync(new URL(`../public${category.image}`, import.meta.url))).length, 10);
});
