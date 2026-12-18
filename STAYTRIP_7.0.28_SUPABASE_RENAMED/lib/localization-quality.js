// Detect exact English string reuse without flagging established brand names and loanwords.
// This is a mechanical guardrail, not a substitute for native-speaker linguistic review.
export const ACCEPTED_IDENTICAL_TRANSLATION_KEYS = Object.freeze({
  vi: ['email','typeHomestay','typeVilla','typeResort','homestay'],
  de: ['typeHotel','typeHomestay','typeVilla','typeResort','detail','hotel','villa','resort'],
  es: ['typeHotel','typeVilla','hotel','villa','resort'],
  fr: ['description','typeVilla','notifications','villa'],
  pt: ['typeHotel','typeResort','hotel','resort'],
  it: ['email','password','typeHotel','typeVilla','typeResort','privacyTitle','account','hotel','villa','resort'],
  nl: ['typeHotel','typeVilla','privacyTitle','inbox','account','detail','hotel','villa'],
  pl: ['typeHotel','hotel'],
  tr: ['typeVilla','villa'],
  ms: ['typeHotel','typeResort','hotel','resort'],
  id: ['email','typeHotel','typeHomestay','hotel','homestay'],
  af: ['typeHotel','typeVilla','hotel','villa'],
  sq: ['email','typeHotel','typeResort','hotel','resort'],
  az: ['typeVilla','villa']
});

export function findExactEnglishMatches(reference, candidate, locale) {
  if (!reference || !candidate || locale === 'en') return [];
  const allowed = new Set(['brand', ...(ACCEPTED_IDENTICAL_TRANSLATION_KEYS[locale] || [])]);
  return Object.keys(reference).filter(key => {
    if (allowed.has(key)) return false;
    const source = reference[key];
    const translated = candidate[key];
    return typeof source === 'string' && typeof translated === 'string' &&
      source.trim().length > 0 && translated.trim() === source.trim();
  });
}
