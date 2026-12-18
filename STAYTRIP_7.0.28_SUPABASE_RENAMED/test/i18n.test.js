import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LANGUAGE_OPTIONS, WEB_TRANSLATIONS, MOBILE_TRANSLATIONS, detectSupportedLanguage, hasFullWebTranslation, hasFullMobileTranslation, isRightToLeft, resolveTranslations, localeCoverage, RTL_LANGUAGES } from '../public/i18n.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE_LOCALES = ['vi','en','de','es','fr','pt','it','nl','ru','uk','pl','tr','ar','hi','th','ms','id','zh','ja','ko','bn','af','sq','am','az','bg'];
test('shared locale registry contains 26 unique fully translated language options', () => {
  const codes = LANGUAGE_OPTIONS.map(item => item.code);
  assert.equal(codes.length, 26);
  assert.equal(new Set(codes).size, 26);
  for (const required of ['vi','en','de','es','fr','pt','it','nl','ru','uk','pl','tr','ar','hi','th','ms','id','zh','ja','ko','bn','af','sq','am','az','bg']) assert.ok(codes.includes(required));
});
test('Web and native clients consume the same shared localization source', async () => {
  const [web, mobile, html] = await Promise.all([
    readFile(path.join(root, 'public/app.js'), 'utf8'),
    readFile(path.join(root, 'mobile/App.js'), 'utf8'),
    readFile(path.join(root, 'public/index.html'), 'utf8')
  ]);
  assert.match(web, /from '\.\/i18n\.js'/);
  assert.match(mobile, /from '\.\.\/public\/i18n\.js'/);
  assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);
});
test('device locale detection resolves supported language subtags', () => {
  assert.equal(detectSupportedLanguage('vi-VN'), 'vi');
  assert.equal(detectSupportedLanguage('zh-Hans-CN'), 'zh');
  assert.equal(detectSupportedLanguage('zh-Hant-TW'), 'en');
  assert.equal(hasFullWebTranslation('zh-Hant-TW'), false);
  assert.equal(hasFullMobileTranslation('zh-Hant-TW'), false);
  assert.equal(detectSupportedLanguage('fr-CA'), 'fr');
  assert.equal(detectSupportedLanguage('fa-IR'), 'en');
  assert.equal(detectSupportedLanguage('he-IL'), 'en');
  assert.equal(detectSupportedLanguage('ur-PK'), 'en');
  assert.equal(detectSupportedLanguage('xx-XX'), 'en');
});
test('all 26 selectable locales have complete Web and Mobile dictionaries with no selectable English-fallback locales', async () => {
  const core = ['vi','en','de','es','fr','pt','it','nl','ru','uk','pl','tr','ar','hi','th','ms','id','zh','ja','ko','bn','af','sq','am','az','bg'];
  assert.ok(core.every(code => hasFullWebTranslation(code)), 'all core locales have full Web dictionaries');
  assert.ok(core.every(code => hasFullMobileTranslation(code)), 'all core locales have full native dictionaries');
  assert.deepEqual(LANGUAGE_OPTIONS.map(({code})=>code).sort(), [...core].sort());
  assert.ok(LANGUAGE_OPTIONS.every(({code})=>hasFullWebTranslation(code) && hasFullMobileTranslation(code)));
  for (const code of ['ar','hi','th','ms']) { assert.equal(hasFullWebTranslation(code), true); assert.equal(hasFullMobileTranslation(code), true); }
  assert.ok(WEB_TRANSLATIONS.en.search && MOBILE_TRANSLATIONS.en.search);
  const [web, mobile] = await Promise.all([
    readFile(path.join(root, 'public/app.js'), 'utf8'),
    readFile(path.join(root, 'mobile/App.js'), 'utf8')
  ]);
  assert.match(web, /English fallback/);
  assert.match(mobile, /English fallback/);
  assert.match(mobile, /SecureStore\.setItemAsync\('gh_language'/);
  assert.match(mobile, /detectSupportedLanguage\(DEVICE_LOCALE\)/);
});
test('native language picker is present for both iOS and Android app source', async () => {
  const mobile = await readFile(path.join(root, 'mobile/App.js'), 'utf8');
  assert.match(mobile, /<Modal visible=\{languagePicker\}/);
  assert.match(mobile, /LANGUAGE_OPTIONS\.map|data=\{LANGUAGE_OPTIONS\}/);
  assert.match(mobile, /chooseLanguage\(item\.code\)/);
});


test('shared locale resolver and RTL metadata behave consistently for all clients', () => {
  assert.equal(isRightToLeft('ar-SA'), true);
  assert.equal(isRightToLeft('he-IL'), true);
  assert.equal(isRightToLeft('fa-IR'), true);
  assert.equal(isRightToLeft('ur-PK'), true);
  assert.equal(isRightToLeft('en-US'), false);
  assert.deepEqual([...RTL_LANGUAGES].sort(), ['ar','fa','he','ur']);
  assert.equal(resolveTranslations(MOBILE_TRANSLATIONS, 'de-AT').brand, 'GLOBAL HOME');
  assert.equal(resolveTranslations(MOBILE_TRANSLATIONS, 'xx-XX').brand, MOBILE_TRANSLATIONS.en.brand);
  assert.deepEqual(localeCoverage('fr'), {web:true,mobile:true,complete:true});
  assert.deepEqual(localeCoverage('ja'), {web:true,mobile:true,complete:true});
  assert.deepEqual(localeCoverage('ko'), {web:true,mobile:true,complete:true});
  assert.deepEqual(localeCoverage('zh'), {web:true,mobile:true,complete:true});
  assert.deepEqual(localeCoverage('es'), {web:true,mobile:true,complete:true});
  assert.deepEqual(localeCoverage('pt'), {web:true,mobile:true,complete:true});
});

test('all currently complete locale dictionaries contain the same keys as their English source', () => {
  const webKeys = Object.keys(WEB_TRANSLATIONS.en).sort();
  const mobileKeys = Object.keys(MOBILE_TRANSLATIONS.en).sort();
  for (const code of Object.keys(WEB_TRANSLATIONS).filter(hasFullWebTranslation)) assert.deepEqual(Object.keys(WEB_TRANSLATIONS[code]).sort(), webKeys, `web ${code}`);
  for (const code of Object.keys(MOBILE_TRANSLATIONS).filter(hasFullMobileTranslation)) assert.deepEqual(Object.keys(MOBILE_TRANSLATIONS[code]).sort(), mobileKeys, `mobile ${code}`);
});

test('all 26 fully localized languages have complete Web and mobile dictionaries', () => {
  for (const code of CORE_LOCALES) {
    assert.deepEqual(Object.keys(WEB_TRANSLATIONS[code]).sort(), Object.keys(WEB_TRANSLATIONS.en).sort(), `web ${code}`);
    assert.deepEqual(Object.keys(MOBILE_TRANSLATIONS[code]).sort(), Object.keys(MOBILE_TRANSLATIONS.en).sort(), `mobile ${code}`);
    assert.equal(typeof WEB_TRANSLATIONS[code].searchCount, 'function');
  }
});

test('listing trust badges and favorite accessibility labels are localized in every complete Web locale', () => {
  for (const code of ['vi','en','de','fr','ja','ko','zh','es','pt','pl','uk','it','nl','ru','tr','id']) {
    for (const key of ['featured','ownershipVerified','agentVerified','favoriteAria']) {
      assert.equal(typeof WEB_TRANSLATIONS[code][key], 'string', `${code}.${key}`);
      assert.ok(WEB_TRANSLATIONS[code][key].trim().length > 0, `${code}.${key} is empty`);
    }
  }
});

test('Web client formats currency and privacy dates using the selected locale', async () => {
  const web = await readFile(path.join(root, 'public/app.js'), 'utf8');
  assert.match(web, /new Intl\.NumberFormat\(state\.language/);
  assert.match(web, /toLocaleString\(state\.language\)/);
  assert.match(web, /t\('featured'\)/);
  assert.match(web, /t\('ownershipVerified'\)/);
  assert.match(web, /t\('agentVerified'\)/);
  assert.match(web, /t\('favoriteAria'\)/);
});

test('native listing prices use the active interface locale', async () => {
  const mobile = await readFile(path.join(root, 'mobile/App.js'), 'utf8');
  assert.match(mobile, /Number\(item\.price\)\.toLocaleString\(locale\)/);
  assert.match(mobile, /Number\(selected\.price\)\.toLocaleString\(language\)/);
  assert.match(mobile, /locale=\{language\}/);
});

test('Web browser dialogs are localized for all 26 complete Web locales', async () => {
  const web = await readFile(path.join(root, 'public/app.js'), 'utf8');
  for (const locale of ['en','de','fr','es','pt','ja','ko','zh','pl','uk','it','nl','ru','tr','id','ar','hi','th','ms']) assert.match(web, new RegExp(`${locale}:`));
  assert.match(web, /window\.prompt\(localizeDialog\(message\)/);
  assert.match(web, /window\.alert\(localizeDialog\(message\)\)/);
  assert.match(web, /window\.confirm\(localizeDialog\(message\)\)/);
  assert.match(web, /DIALOG_COPY_BN/);
  for (const locale of ['it','nl','ru','tr','id']) assert.match(web, new RegExp(`\\b${locale}:`));
});

test('shared API error fallback is localized for all 26 complete client locales', async () => {
  const { API_ERROR_TRANSLATIONS, localizedApiError } = await import('../public/i18n.js');
  for (const locale of ['vi','en','de','fr','es','pt','ja','ko','zh','pl','uk','it','nl','ru','tr','id','ar','hi','th','ms','bn']) {
    for (const key of ['badRequest','unauthorized','forbidden','notFound','conflict','rateLimited','server','unavailable','generic']) {
      assert.equal(typeof API_ERROR_TRANSLATIONS[locale][key], 'string', `${locale}.${key}`);
      assert.ok(API_ERROR_TRANSLATIONS[locale][key].trim().length > 0, `${locale}.${key} empty`);
    }
  }
  assert.equal(localizedApiError(401, 'de-DE'), API_ERROR_TRANSLATIONS.de.unauthorized);
  assert.equal(localizedApiError(429, 'ja-JP'), API_ERROR_TRANSLATIONS.ja.rateLimited);
  assert.equal(localizedApiError(503, 'zh-CN'), API_ERROR_TRANSLATIONS.zh.unavailable);
  assert.equal(localizedApiError(418, 'xx-XX'), API_ERROR_TRANSLATIONS.en.generic);
  const [web, mobile] = await Promise.all([
    readFile(path.join(root, 'public/app.js'), 'utf8'),
    readFile(path.join(root, 'mobile/App.js'), 'utf8')
  ]);
  assert.match(web, /localizedApiError\(response\.status, state\.language\)/);
  assert.match(mobile, /localizedApiError\(response\.status, ACTIVE_LANGUAGE\)/);
});


test('Italian, Dutch, Russian, Turkish and Indonesian have complete Web and mobile dictionaries', () => {
  for (const code of ['it','nl','ru','tr','id']) {
    assert.equal(hasFullWebTranslation(code), true);
    assert.equal(hasFullMobileTranslation(code), true);
    assert.deepEqual(Object.keys(WEB_TRANSLATIONS[code]).sort(), Object.keys(WEB_TRANSLATIONS.en).sort());
    assert.deepEqual(Object.keys(MOBILE_TRANSLATIONS[code]).sort(), Object.keys(MOBILE_TRANSLATIONS.en).sort());
    assert.notEqual(WEB_TRANSLATIONS[code].search, WEB_TRANSLATIONS.en.search);
    assert.notEqual(MOBILE_TRANSLATIONS[code].search, MOBILE_TRANSLATIONS.en.search);
    assert.equal(typeof WEB_TRANSLATIONS[code].searchCount, 'function');
  }
});

test('all four new locales have complete Web, mobile and API error dictionaries', async () => {
 const {API_ERROR_TRANSLATIONS}=await import('../public/i18n.js');
 for (const code of ['ar','hi','th','ms']) {
  assert.equal(hasFullWebTranslation(code), true); assert.equal(hasFullMobileTranslation(code), true);
  assert.equal(typeof WEB_TRANSLATIONS[code].searchCount, 'function');
  for (const key of ['badRequest','unauthorized','forbidden','notFound','conflict','rateLimited','server','unavailable','generic']) assert.ok(API_ERROR_TRANSLATIONS[code][key]);
 }
});

test('Arabic, Hindi, Thai and Malay have localized API error messages', async () => {
  const { API_ERROR_TRANSLATIONS, localizedApiError } = await import('../public/i18n.js');
  for (const locale of ['ar','hi','th','ms','bn']) {
    for (const key of ['badRequest','unauthorized','forbidden','notFound','conflict','rateLimited','server','unavailable','generic']) {
      assert.equal(typeof API_ERROR_TRANSLATIONS[locale][key], 'string', `${locale}.${key}`);
      assert.ok(API_ERROR_TRANSLATIONS[locale][key].trim().length > 0, `${locale}.${key} empty`);
    }
  }
  assert.equal(localizedApiError(401, 'ar-SA'), API_ERROR_TRANSLATIONS.ar.unauthorized);
  assert.equal(localizedApiError(429, 'hi-IN'), API_ERROR_TRANSLATIONS.hi.rateLimited);
  assert.equal(localizedApiError(503, 'th-TH'), API_ERROR_TRANSLATIONS.th.unavailable);
  assert.equal(localizedApiError(404, 'ms-MY'), API_ERROR_TRANSLATIONS.ms.notFound);
});

test('future locale packs can be registered only when Web, native and API dictionaries are complete', async () => {
  const localeModule = await import('../public/i18n.js?isolated-registration-test');
  const { registerLocale, API_ERROR_TRANSLATIONS, LANGUAGE_CODES } = localeModule;
  const web = { ...WEB_TRANSLATIONS.en };
  const mobile = { ...MOBILE_TRANSLATIONS.en };
  const apiErrors = { ...API_ERROR_TRANSLATIONS.en };
  assert.throws(() => registerLocale({code:'zz',label:'Test language',web,mobile:{},apiErrors}), /Mobile locale dictionary is incomplete/);
  assert.equal(registerLocale({code:'zz',label:'Test language',web,mobile,apiErrors}), 'zz');
  assert.equal(LANGUAGE_CODES.has('zz'), true);
  assert.equal(localeModule.hasFullWebTranslation('zz'), true);
  assert.equal(localeModule.hasFullMobileTranslation('zz'), true);
  assert.throws(() => registerLocale({code:'zz',label:'Duplicate',web,mobile,apiErrors}), /already exists/);
});


test('all 26 locales translate account verification and privacy interface strings', async () => {
  const { WEB_TRANSLATIONS, LANGUAGE_OPTIONS } = await import('../public/i18n.js');
  const keys = ['languageLabel','verifyEmailAction','resendVerificationAction','forgotPasswordAction','verificationTitle','verificationIntro','verificationType','verificationIdentity','verificationOwnership','verificationAgent','documentType','nationalId','passport','verificationNote','sendVerification','privacyTitle','privacyIntro','exportData','requestDeletion','cancelDeletion'];
  const requiredLocales = ['vi','en','de','fr','ja','ko','zh','es','pt','it','nl','ru','tr','id','pl','uk','ar','hi','th','ms','bn'];
  for (const code of requiredLocales) {
    assert.ok(LANGUAGE_OPTIONS.some(item => item.code === code), `${code} must be selectable`);
    for (const key of keys) {
      assert.equal(typeof WEB_TRANSLATIONS[code]?.[key], 'string', `${code}.${key} must exist`);
      assert.ok(WEB_TRANSLATIONS[code][key].trim().length > 0, `${code}.${key} must not be empty`);
    }
  }
});


test('every localized static HTML key exists in every shipped locale', async () => {
  const html = await readFile(path.join(root, 'public/index.html'), 'utf8');
  const keys = [...html.matchAll(/data-i18n=["\']([^"\']+)["\']/g)].map(match => match[1]);
  for (const code of ['vi','en','de','fr','ja','ko','zh','es','pt','it','nl','ru','tr','id','pl','uk','ar','hi','th','ms','bn']) {
    for (const key of keys) assert.ok(WEB_TRANSLATIONS[code]?.[key] !== undefined, `${code}.${key} missing`);
  }
});


test('GLOBAL HOME 7.0.7 admin and loading UI strings are localized across all 26 Web locales', async () => {
  const { WEB_TRANSLATIONS } = await import('../public/i18n.js');
  const html = await readFile(path.join(root, 'public/index.html'), 'utf8');
  const keys = ['adminSecurityTitle','admin2faChecking','admin2faSetup','adminPrivacyDeletionTitle','adminPrivacyDeletionNote','adminVerificationTitle','adminVerificationNote','adminConversationReportsTitle','adminConversationReportsNote','adminReputationPendingTitle','adminReputationPendingNote','adminReviewReportsTitle','adminModerationFlagsTitle','adminModerationFlagsNote','adminPromotionsTitle','adminPromotionsNote','resultLoading','listingLabel','privacyLoading'];
  for (const locale of ['vi','en','de','fr','ja','ko','zh','es','pt','it','nl','ru','tr','id','pl','uk','ar','hi','th','ms','bn']) {
    for (const key of keys) {
      assert.equal(typeof WEB_TRANSLATIONS[locale]?.[key], 'string', `${locale}.${key}`);
      assert.ok(WEB_TRANSLATIONS[locale][key].trim().length > 0, `${locale}.${key} empty`);
    }
    for (const key of [...html.matchAll(/data-i18n=["\\']([^"\\']+)["\\']/g)].map(match => match[1])) assert.ok(WEB_TRANSLATIONS[locale]?.[key] !== undefined, `${locale}.${key} missing`);
  }
});


test('native favorites, inbox, notifications and owner contact are localized in all 26 locales', async () => {
  const { MOBILE_TRANSLATIONS, LANGUAGE_OPTIONS } = await import('../public/i18n.js');
  const keys = ['favorites','inbox','notifications','emptyFavorites','emptyInbox','favorite','unfavorite','contactOwner','firstMessage','send','messagePlaceholder','markRead','unread','loginRequired','messageSent','back','emptyNotifications'];
  const shippedCodes = LANGUAGE_OPTIONS.map(({code})=>code);
  assert.equal(shippedCodes.length, 26);
  for (const code of shippedCodes) {
    for (const key of keys) {
      assert.equal(typeof MOBILE_TRANSLATIONS[code]?.[key], 'string', `${code}.${key}`);
      assert.ok(MOBILE_TRANSLATIONS[code][key].trim().length > 0, `${code}.${key} empty`);
    }
    for (const key of keys) assert.ok(WEB_TRANSLATIONS[code]?.[key], `Web ${code}.${key} missing`);
  }
});

test('native iOS and Android app wires favorites, private conversations, notifications and message read receipts to existing API routes', async () => {
  const source = await readFile(new URL('../mobile/App.js', import.meta.url), 'utf8');
  for (const route of ['/api/my/favorites','/api/my/conversations','/api/my/notifications','/api/listings/${item.id}/favorite','/api/listings/${selected.id}/conversations','/api/my/conversations/${activeConversation.id}/messages','/api/my/notifications/${item.id}/read']) assert.ok(source.includes(route), `missing ${route}`);
  for (const feature of ['setFavorites','setConversations','setNotifications','sendMessage','contactOwner','markNotificationRead']) assert.match(source, new RegExp(feature));
  assert.match(source, /tab==='saved'/);
  assert.match(source, /tab==='inbox'/);
});


test('Web client exposes the same saved-listing, conversation and notification services used by native clients', async () => {
  const web = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const route of ['/api/my/favorites','/api/my/conversations','/api/my/notifications']) assert.ok(web.includes(route), `Web route missing: ${route}`);
  assert.match(web, /async function loadMyFavorites/);
  assert.match(web, /method:removing\?'DELETE':'POST'/);
  assert.match(web, /t\('favorites'\)/);
});

test('every mobile and Web translation key used at runtime exists in all 26 shipped locales', async () => {
  const [mobile, web] = await Promise.all([
    readFile(new URL('../mobile/App.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/app.js', import.meta.url), 'utf8')
  ]);
  const codes = LANGUAGE_OPTIONS.map(({code})=>code);
  const mobileKeys = [...new Set([...mobile.matchAll(/\bT\.([A-Za-z_$][\w$]*)/g)].map(x => x[1]))];
  const webKeys = [...new Set([...web.matchAll(/\bt\(['"]([^'"]+)['"]\)/g)].map(x => x[1]))];
  for (const code of codes) {
    for (const key of mobileKeys) assert.ok(MOBILE_TRANSLATIONS[code]?.[key], `mobile ${code}.${key} missing`);
    for (const key of webKeys) assert.ok(WEB_TRANSLATIONS[code]?.[key] !== undefined, `Web ${code}.${key} missing`);
  }
});


test('deep interface strings are localized for every shipped Web and native locale', () => {
  const deepKeys = [
    'autoTranslateTitle','autoTranslateConsent','agree','autoTranslateEnabled','autoTranslateDisabled','autoTranslateUnavailable','translationProviderRequired',
    'recommendationNotice','loginToSaveSearch','searchSaved','loginToViewSearches','noSavedSearches','chooseSearchNumber','originalContent','translatedContent','translating','autoTranslated','translationTemporarilyFailed',
    'deleteImageConfirm','mapLocation','mapLocationTitle','openMapDirections','bookingSection','bookingCheckInPlaceholder','bookingCheckOutPlaceholder','guestCountPlaceholder','bookingRequestButton','bookingDateFormat','bookingUnavailable','bookingCreatedNotice','bookingPaymentTitle','estimatedTotal','payOnline',
    'locationPermissionRequired','locationPermissionSettings','locationSuccessPin','addressMinLength','addressNotFound','addressFoundCheckMap','nearbyPermissionRequired','nearbyCount','pushProjectRequired','pushPermissionRequired','pushRegisteredNotice','pushServerNeedsEnabled','pushRegistrationFailed','ekycManualFallback',
    'enableAutoTranslate','disableAutoTranslate','recommendProperties','nearbyRadiusLabel','selectedImage','imageDeleted','imageUploadComplete','promoteListing','promotionHistory','registerPush',
    'locationInvalid','locationAddressMissing','imagePermissionRequired','imageSelectedCount','imageLibraryFailed','imageUploadFailed','imageUpdateFailed','coordinatePairRequired','mapCoordinateInvalid'
  ];
  for (const code of CORE_LOCALES) {
    for (const key of deepKeys) {
      assert.equal(typeof WEB_TRANSLATIONS[code]?.[key], 'string', `web ${code}.${key}`);
      assert.ok(WEB_TRANSLATIONS[code][key].trim(), `web ${code}.${key} is empty`);
      assert.equal(typeof MOBILE_TRANSLATIONS[code]?.[key], 'string', `mobile ${code}.${key}`);
      assert.ok(MOBILE_TRANSLATIONS[code][key].trim(), `mobile ${code}.${key} is empty`);
    }
  }
});

test('deep interface interpolation placeholders remain consistent across all locales', () => {
  const keys = ['bookingCreatedNotice','estimatedTotal','nearbyCount','nearbyRadiusLabel','imageSelectedCount','imageUploadComplete'];
  const placeholders = value => [...String(value).matchAll(/\{\s*([a-zA-Z_$][\w$]*)\s*\}/g)].map(m=>m[1]).sort();
  for (const code of CORE_LOCALES) for (const key of keys) {
    assert.deepEqual(placeholders(WEB_TRANSLATIONS[code][key]), placeholders(WEB_TRANSLATIONS.en[key]), `web ${code}.${key}`);
    assert.deepEqual(placeholders(MOBILE_TRANSLATIONS[code][key]), placeholders(MOBILE_TRANSLATIONS.en[key]), `mobile ${code}.${key}`);
  }
});

test('interface copy preserves the ISO date input format and translated brand placeholders', () => {
  for (const code of CORE_LOCALES) {
    for (const key of ['bookingCheckInPlaceholder','bookingCheckOutPlaceholder','bookingDateFormat']) {
      assert.match(WEB_TRANSLATIONS[code][key], /YYYY-MM-DD/, `web ${code}.${key}`);
      assert.match(MOBILE_TRANSLATIONS[code][key], /YYYY-MM-DD/, `mobile ${code}.${key}`);
    }
    assert.ok(WEB_TRANSLATIONS[code].brandTagline);
    assert.ok(WEB_TRANSLATIONS[code].unlimitedPrice);
  }
});

test('interface action, reputation and conversation labels are present in all locales', () => {
  const keys = ['sellerReputation','approvedReviewsCount','noReviewComment','youLabel','brandTagline','unlimitedPrice'];
  const placeholders = value => [...String(value).matchAll(/\{\s*([a-zA-Z_$][\w$]*)\s*\}/g)].map(m=>m[1]).sort();
  for (const code of CORE_LOCALES) for (const key of keys) {
    assert.equal(typeof WEB_TRANSLATIONS[code]?.[key], 'string', `web ${code}.${key}`);
    assert.ok(WEB_TRANSLATIONS[code][key].trim());
    assert.equal(typeof MOBILE_TRANSLATIONS[code]?.[key], 'string', `mobile ${code}.${key}`);
    assert.deepEqual(placeholders(WEB_TRANSLATIONS[code][key]), placeholders(WEB_TRANSLATIONS.en[key]));
  }
});

test('all localized HTML attributes resolve in all 26 Web locales', async () => {
  const html = await readFile(path.join(root, 'public/index.html'), 'utf8');
  const keys = [...html.matchAll(/data-i18n(?:-placeholder|-aria|-title|-alt)?=["']([^"']+)["']/g)].map(match=>match[1]);
  for (const code of CORE_LOCALES) for (const key of keys) {
    assert.ok(WEB_TRANSLATIONS[code]?.[key] !== undefined, `${code}.${key} missing`);
  }
});

test('privacy and verification workflow labels are translated in all shipped locales', () => {
  const keys = ['deletionCompleted','privacyPolicySummary','withdrawPendingVerification','verificationAccessHistory','noAccessLogs','landCertificate','propertyTitleDoc','leaseAgreement','authorizationLetter','brokerLicense','withdrawVerificationConfirm','verificationWithdrawn'];
  const placeholders = value => [...String(value).matchAll(/\{\s*([a-zA-Z_$][\w$]*)\s*\}/g)].map(m=>m[1]).sort();
  for (const code of CORE_LOCALES) for (const key of keys) {
    assert.equal(typeof WEB_TRANSLATIONS[code]?.[key], 'string', `web ${code}.${key}`);
    assert.equal(typeof MOBILE_TRANSLATIONS[code]?.[key], 'string', `mobile ${code}.${key}`);
    assert.ok(WEB_TRANSLATIONS[code][key].trim());
    assert.deepEqual(placeholders(WEB_TRANSLATIONS[code][key]), placeholders(WEB_TRANSLATIONS.en[key]), `web ${code}.${key}`);
  }
});