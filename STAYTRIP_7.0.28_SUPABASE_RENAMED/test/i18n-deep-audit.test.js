import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LANGUAGE_OPTIONS, WEB_TRANSLATIONS, MOBILE_TRANSLATIONS, hasFullWebTranslation, hasFullMobileTranslation, isRightToLeft, localizedApiError, resolveTranslations } from '../public/i18n.js';
import { findExactEnglishMatches } from '../lib/localization-quality.js';

test('every shipped locale covers all statically referenced Web and Mobile UI keys', async () => {
  const [webSource, mobileSource, html] = await Promise.all([
    readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/App.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/index.html', import.meta.url), 'utf8')
  ]);
  const webKeys = [...new Set([...webSource.matchAll(/\bt\(['"]([A-Za-z0-9_$]+)['"]\)/g)].map(match => match[1]))];
  const mobileKeys = [...new Set([...mobileSource.matchAll(/\bT\.([A-Za-z_$][\w$]*)/g)].map(match => match[1]))];
  const htmlKeys = [...new Set([...html.matchAll(/data-i18n(?:-placeholder|-aria|-title|-alt)?=["']([^"']+)["']/g)].map(match => match[1]))];
  const full = new Set(['vi','en','de','es','fr','pt','it','nl','ru','uk','pl','tr','ar','hi','th','ms','id','zh','ja','ko','bn','af','sq','am','az','bg']);
  assert.equal(LANGUAGE_OPTIONS.length, 26);
  for (const { code } of LANGUAGE_OPTIONS) {
    if (full.has(code)) {
      for (const key of webKeys) assert.ok(Object.hasOwn(WEB_TRANSLATIONS[code] || {}, key), `Web ${code}.${key}`);
      for (const key of mobileKeys) assert.ok(Object.hasOwn(MOBILE_TRANSLATIONS[code] || {}, key), `Mobile ${code}.${key}`);
      for (const key of htmlKeys) assert.ok(Object.hasOwn(WEB_TRANSLATIONS[code] || {}, key), `HTML ${code}.${key}`);
      assert.equal(hasFullWebTranslation(code), true, `Web dictionary incomplete: ${code}`);
      assert.equal(hasFullMobileTranslation(code), true, `Mobile dictionary incomplete: ${code}`);
    } else {
      assert.equal(hasFullWebTranslation(code), false, `${code} must be marked as English fallback`);
      assert.equal(hasFullMobileTranslation(code), false, `${code} must be marked as English fallback`);
      assert.equal(resolveTranslations(WEB_TRANSLATIONS, code).search, WEB_TRANSLATIONS.en.search);
      assert.equal(resolveTranslations(MOBILE_TRANSLATIONS, code).search, MOBILE_TRANSLATIONS.en.search);
    }
  }
});

test('locale formatting and RTL metadata are valid for every selectable language', () => {
  for (const { code } of LANGUAGE_OPTIONS) {
    assert.doesNotThrow(() => new Intl.DateTimeFormat(code).format(new Date('2026-12-04T12:00:00Z')));
    assert.doesNotThrow(() => new Intl.NumberFormat(code).format(1234567.89));
    assert.equal(isRightToLeft(code), ['ar','fa','he','ur'].includes(code));
    for (const status of [400,401,403,404,409,429,500,503]) assert.ok(localizedApiError(status, code));
  }
  for (const code of ['he','fa','ur']) assert.equal(isRightToLeft(code), true);
});

test('native listing and private message views keep source text and label translations separately', async () => {
  const source = await readFile(new URL('../mobile/App.js', import.meta.url), 'utf8');
  assert.match(source, /T\.originalContent/);
  assert.match(source, /T\.translatedContent/);
  assert.match(source, /pending=messages\.slice\(-20\)/);
  assert.match(source, /translateText\(message\.body,'auto','private'\)/);
});

test('fully localized dictionaries do not silently reuse exact English UI strings', () => {
  assert.equal(LANGUAGE_OPTIONS.length, 26);
  for (const { code } of LANGUAGE_OPTIONS) {
    if (code === 'en') continue;
    const webMatches = findExactEnglishMatches(WEB_TRANSLATIONS.en, WEB_TRANSLATIONS[code] || {}, code);
    const mobileMatches = findExactEnglishMatches(MOBILE_TRANSLATIONS.en, MOBILE_TRANSLATIONS[code] || {}, code);
    assert.deepEqual(webMatches, [], `Untranslated exact-English Web strings in ${code}: ${webMatches.join(', ')}`);
    assert.deepEqual(mobileMatches, [], `Untranslated exact-English Mobile strings in ${code}: ${mobileMatches.join(', ')}`);
  }
});

test('Bengali messaging, saved-listing and translation-consent labels are localized', () => {
  for (const key of ['favorites','inbox','notifications','emptyFavorites','emptyInbox','favorite','unfavorite','contactOwner','firstMessage','send','messagePlaceholder','markRead','unread','loginRequired','messageSent','back','emptyNotifications','accountDeletion','searchAddress','useMyLocation','searchNearby','translateContent','deleteImage','replaceImage','translationConsent']) {
    assert.notEqual(WEB_TRANSLATIONS.bn[key], WEB_TRANSLATIONS.en[key], `Web Bengali fallback: ${key}`);
    assert.notEqual(MOBILE_TRANSLATIONS.bn[key], MOBILE_TRANSLATIONS.en[key], `Mobile Bengali fallback: ${key}`);
  }
  assert.equal(MOBILE_TRANSLATIONS.bn.brand, 'GLOBAL HOME');
});
