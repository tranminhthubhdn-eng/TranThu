import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const appConfig = require('../mobile/app.config.js');
const base = require('../mobile/app.json').expo;
const eas = require('../mobile/eas.json');

test('native app config permits UI-only local development but requires a clean HTTPS origin for builds', () => {
  const previous = { api: process.env.EXPO_PUBLIC_API_BASE_URL, node: process.env.NODE_ENV, eas: process.env.EAS_BUILD_PROFILE, build: process.env.EAS_BUILD };
  try {
    delete process.env.EXPO_PUBLIC_API_BASE_URL; delete process.env.NODE_ENV; delete process.env.EAS_BUILD_PROFILE; delete process.env.EAS_BUILD;
    const local = appConfig({ config: base });
    assert.equal(local.extra.apiBaseUrl, '');
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://globalhome.app';
    const result = appConfig({ config: base });
    assert.equal(result.extra.apiBaseUrl, 'https://globalhome.app');
    for (const invalid of ['http://globalhome.app','https://globalhome.app/api','https://user:pass@globalhome.app','https://globalhome.app?x=1']) {
      process.env.EXPO_PUBLIC_API_BASE_URL = invalid;
      assert.throws(() => appConfig({ config: base }), /HTTPS origin/);
    }
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    process.env.EAS_BUILD_PROFILE = 'preview';
    assert.throws(() => appConfig({ config: base }), /before an EAS or production build/);
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://globalhome.app';
    assert.equal(appConfig({ config: base }).extra.apiBaseUrl, 'https://globalhome.app');
  } finally {
    for (const [key,value] of [['EXPO_PUBLIC_API_BASE_URL',previous.api],['NODE_ENV',previous.node],['EAS_BUILD_PROFILE',previous.eas],['EAS_BUILD',previous.build]]) { if (value === undefined) delete process.env[key]; else process.env[key]=value; }
  }
});

test('iOS and Android identifiers and EAS release profiles are consistent', () => {
  assert.equal(base.ios.bundleIdentifier, 'com.staytrip.app');
  assert.equal(base.android.package, 'com.staytrip.app');
  assert.equal(base.version, '7.0.28');
  assert.equal(base.ios.buildNumber, '15');
  assert.equal(base.android.versionCode, 15);
  assert.equal(eas.build.preview.distribution, 'internal');
  assert.equal(eas.build.preview.android.buildType, 'apk');
  assert.equal(eas.build.production.distribution, 'store');
});

test('native app persists session securely and refuses unconfigured API origins', async () => {
  const source = await readFile(new URL('../mobile/App.js', import.meta.url), 'utf8');
  assert.match(source, /SecureStore\.getItemAsync/);
  assert.match(source, /SecureStore\.setItemAsync/);
  assert.match(source, /API_VALID/);
  assert.match(source, /AbortController/);
  assert.match(source, /resend-verification/);
});


test('native push notifications register listeners for foreground delivery and notification taps', async () => {
  const source = await readFile(new URL('../mobile/App.js', import.meta.url), 'utf8');
  assert.match(source, /addNotificationReceivedListener/);
  assert.match(source, /addNotificationResponseReceivedListener/);
  assert.match(source, /setTab\('inbox'\)/);
});

test('native search results list receives bounded flex space and remains scrollable with form controls', async () => {
  const mobile = await readFile(new URL('../mobile/App.js', import.meta.url), 'utf8');
  assert.match(mobile, /style=\{\[s\.content,\{flex:1,minHeight:0\}\]\}/);
  assert.match(mobile, /<FlatList style=\{\{flex:1\}\}/);
  assert.match(mobile, /keyboardShouldPersistTaps="handled"/);
});

test('native trust and privacy controls call existing authenticated APIs', async () => {
  const source = await readFile(new URL('../mobile/App.js', import.meta.url), 'utf8');
  for (const route of ['/api/my/verifications','/api/my/privacy/export','/api/my/privacy/deletion-request','/api/my/reviews','/report','/block']) assert.ok(source.includes(route), `missing ${route}`);
  assert.match(source, /submitIdentityVerification/);
  assert.match(source, /requestAccountDeletion/);
  assert.match(source, /cancelAccountDeletion/);
  assert.match(source, /trustPrivacy/);
  assert.match(source, /reportConversation/);
  assert.match(source, /blockConversation/);
});

test('native trust and privacy labels exist in all 26 locales', async () => {
  const source = await readFile(new URL('../public/i18n.js', import.meta.url), 'utf8');
  const { LANGUAGE_OPTIONS, MOBILE_TRANSLATIONS } = await import('../public/i18n.js');
  const keys = ['trustPrivacy','verificationTitle','emailVerified','statusVerified','statusNotVerified','identityStatus','documentType','nationalId','passport','verificationNote','submitVerification','refreshStatus','privacyTitle','exportData','exportReady','requestDeletion','deletionCoolingOff','deletionPending','currentPasswordConfirm','cancelDeletion','verificationSent','deletionSent','deletionCancelled','myReviews','noReviews','reportConversation','blockUser','blockConfirmTitle','blockConfirmMessage','reportSent','userBlocked'];
  assert.ok(source.includes('native trust, identity verification and privacy controls'));
  const core = ['vi','en','de','es','fr','pt','it','nl','ru','uk','pl','tr','ar','hi','th','ms','id','zh','ja','ko','bn','af','sq','am','az','bg'];
  for (const code of core) for (const key of keys) assert.ok(typeof MOBILE_TRANSLATIONS[code]?.[key] === 'string' && MOBILE_TRANSLATIONS[code][key].length > 0, `${code}.${key} missing`);
});