import { LANGUAGE_OPTIONS, WEB_TRANSLATIONS, MOBILE_TRANSLATIONS, hasFullWebTranslation, hasFullMobileTranslation } from '../public/i18n.js';
import { findExactEnglishMatches } from '../lib/localization-quality.js';
const CORE = new Set(['vi','en','de','es','fr','pt','it','nl','ru','uk','pl','tr','ar','hi','th','ms','id','zh','ja','ko','bn','af','sq','am','az','bg']);
const results = [];
for (const { code } of LANGUAGE_OPTIONS) {
  for (const [surface, dictionaries, isFull] of [
    ['web', WEB_TRANSLATIONS, hasFullWebTranslation(code)],
    ['mobile', MOBILE_TRANSLATIONS, hasFullMobileTranslation(code)]
  ]) {
    const base = dictionaries.en || {};
    const current = dictionaries[code] || {};
    const missing = Object.keys(base).filter(key => !(key in current));
    const blank = Object.keys(base).filter(key => key in current && (typeof current[key] === 'string' && !current[key].trim()));
    const typeMismatch = Object.keys(base).filter(key => key in current && typeof base[key] !== typeof current[key]);
    const placeholders = value => [...String(value).matchAll(/\{\s*([a-zA-Z_$][\w$]*)\s*\}/g)].map(m => m[1]).sort().join(',');
    const placeholderMismatch = Object.keys(base).filter(key => key in current && typeof base[key] === 'string' && typeof current[key] === 'string' && placeholders(base[key]) !== placeholders(current[key]));
    const exactEnglishMatches = findExactEnglishMatches(base, current, code);
    results.push({ locale: code, surface, status: isFull ? 'fully-localized' : 'english-fallback', missingKeys: missing.length, blankKeys: blank.length, typeMismatches: typeMismatch.length, placeholderMismatches: placeholderMismatch.length, exactEnglishMatches: exactEnglishMatches.length, examples: { missing: missing.slice(0, 3), blank: blank.slice(0, 3), typeMismatch: typeMismatch.slice(0, 3), placeholderMismatch: placeholderMismatch.slice(0, 3), exactEnglishMatches: exactEnglishMatches.slice(0, 10) } });
  }
}
const errors = results.reduce((a, x) => ({
  blankKeys: a.blankKeys + x.blankKeys,
  typeMismatches: a.typeMismatches + x.typeMismatches,
  placeholderMismatches: a.placeholderMismatches + x.placeholderMismatches,
  exactEnglishMatches: a.exactEnglishMatches + x.exactEnglishMatches
}), { blankKeys: 0, typeMismatches: 0, placeholderMismatches: 0, exactEnglishMatches: 0 });
const summary = {
  selectableLanguages: LANGUAGE_OPTIONS.length,
  fullyLocalizedLanguages: [...CORE].filter(code => hasFullWebTranslation(code) && hasFullMobileTranslation(code)).length,
  englishFallbackLanguages: LANGUAGE_OPTIONS.filter(({code}) => !CORE.has(code)).length,
  missingKeysInFullyLocalizedLocales: results.filter(x => x.status === 'fully-localized').reduce((n,x) => n + x.missingKeys, 0),
  errors,
  results
};
console.log(JSON.stringify(summary, null, 2));
if (errors.blankKeys || errors.typeMismatches || errors.placeholderMismatches || errors.exactEnglishMatches || summary.missingKeysInFullyLocalizedLocales) process.exitCode = 1;
