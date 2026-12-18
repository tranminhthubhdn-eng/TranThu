import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LANGUAGE_OPTIONS,
  WEB_TRANSLATIONS,
  MOBILE_TRANSLATIONS,
  API_ERROR_TRANSLATIONS,
  BATCH_1_PLURAL_FORMS,
  formatPluralMessage,
  hasFullWebTranslation,
  hasFullMobileTranslation
} from '../public/i18n.js';

const locales = ['af', 'sq', 'am', 'az', 'bg'];
const webPluralKeys = ['searchCount', 'nearbyCount', 'imageUploadComplete', 'imageSelectedCount', 'approvedReviewsCount'];
const mobilePluralKeys = ['nearbyCount', 'imageUploadComplete', 'imageSelectedCount', 'approvedReviewsCount'];
const apiKeys = ['badRequest','unauthorized','forbidden','notFound','conflict','rateLimited','server','unavailable','generic'];

test('Batch 1 locales are fully registered across Web, Mobile and API', () => {
  assert.equal(LANGUAGE_OPTIONS.length, 26);
  for (const code of locales) {
    assert.equal(hasFullWebTranslation(code), true, `${code} Web`);
    assert.equal(hasFullMobileTranslation(code), true, `${code} Mobile`);
    assert.equal(Object.keys(WEB_TRANSLATIONS[code]).length, 323);
    assert.equal(Object.keys(MOBILE_TRANSLATIONS[code]).length, 222);
    for (const key of apiKeys) assert.ok(API_ERROR_TRANSLATIONS[code][key], `${code}.${key}`);
    for (const key of webPluralKeys) assert.ok(BATCH_1_PLURAL_FORMS[code].web[key].one && BATCH_1_PLURAL_FORMS[code].web[key].other);
    for (const key of mobilePluralKeys) assert.ok(BATCH_1_PLURAL_FORMS[code].mobile[key].one && BATCH_1_PLURAL_FORMS[code].mobile[key].other);
  }
});

test('Batch 1 plural messages choose a count form and interpolate all variables', () => {
  const counts = [0, 1, 2, 5, 21];
  for (const code of locales) {
    for (const count of counts) {
      const category = new Intl.PluralRules(code).select(count);
      const expectedCategory = category === 'one' ? 'one' : 'other';
      for (const key of webPluralKeys) {
        const forms = BATCH_1_PLURAL_FORMS[code].web[key];
        const vars = { radius: '25' };
        const actual = formatPluralMessage(code, forms, count, vars);
        const expected = forms[expectedCategory].replaceAll('{count}', String(count)).replaceAll('{radius}', '25');
        assert.equal(actual, expected, `${code}.web.${key} count=${count}`);
        assert.ok(!/\{(?:count|radius)\}/.test(actual), `${code}.web.${key} has unresolved placeholder`);
      }
      for (const key of mobilePluralKeys) {
        const forms = BATCH_1_PLURAL_FORMS[code].mobile[key];
        const actual = formatPluralMessage(code, forms, count, { radius: '25' });
        const expected = forms[expectedCategory].replaceAll('{count}', String(count)).replaceAll('{radius}', '25');
        assert.equal(actual, expected, `${code}.mobile.${key} count=${count}`);
        assert.ok(!/\{(?:count|radius)\}/.test(actual), `${code}.mobile.${key} has unresolved placeholder`);
      }
    }
  }
});

test('Batch 1 searchCount remains callable for existing Web rendering code', () => {
  for (const code of locales) {
    assert.equal(typeof WEB_TRANSLATIONS[code].searchCount, 'function');
    assert.equal(WEB_TRANSLATIONS[code].searchCount(1), formatPluralMessage(code, BATCH_1_PLURAL_FORMS[code].web.searchCount, 1));
    assert.equal(WEB_TRANSLATIONS[code].searchCount(2), formatPluralMessage(code, BATCH_1_PLURAL_FORMS[code].web.searchCount, 2));
  }
});