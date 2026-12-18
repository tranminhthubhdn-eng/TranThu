import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MOBILE_TRANSLATIONS, WEB_TRANSLATIONS, LANGUAGE_OPTIONS } from '../public/i18n.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('native client exposes mutual completion and two-way review workflow', async () => {
  const app = await readFile(path.join(root, 'mobile/App.js'), 'utf8');
  assert.match(app, /\/api\/my\/conversations\/\$\{activeConversation\.id\}\/complete/);
  assert.match(app, /\/api\/my\/conversations\/\$\{activeConversation\.id\}\/reviews/);
  assert.match(app, /T\.confirmCompletion/);
  assert.match(app, /T\.submitReview/);
});

test('completion and review labels exist in all 26 Web and mobile locales', () => {
  const coreLocales = ['vi','en','de','es','fr','pt','it','nl','ru','uk','pl','tr','ar','hi','th','ms','id','zh','ja','ko','bn','af','sq','am','az','bg'];
  const keys = ['completionTitle','completionHint','confirmCompletion','reviewTitle','reviewEligibility','reviewCommentHint','submitReview','completionSaved','reviewSubmitted'];
  assert.equal(LANGUAGE_OPTIONS.length, 26);
  for (const code of coreLocales) for (const key of keys) {
    assert.equal(typeof MOBILE_TRANSLATIONS[code]?.[key], 'string', `${code}.${key} mobile`);
    assert.ok(MOBILE_TRANSLATIONS[code][key].length > 0, `${code}.${key} mobile empty`);
    assert.equal(typeof WEB_TRANSLATIONS[code]?.[key], 'string', `${code}.${key} web`);
  }
});