// Dynamic Expo config. Local development may start without a backend so the UI
// and map can be inspected; all EAS builds and production config require HTTPS.
const base = require('./app.json');

module.exports = ({ config }) => {
  const raw = String(process.env.EXPO_PUBLIC_API_BASE_URL || base.expo.extra.apiBaseUrl || '').trim();
  const configured = raw.replace(/\/$/, '');
  const isBuild = Boolean(process.env.EAS_BUILD || process.env.EAS_BUILD_PROFILE) || process.env.NODE_ENV === 'production';
  const easProjectId = String(process.env.EAS_PROJECT_ID || base.expo.extra.eas?.projectId || '').trim();
  const isPlaceholder = !configured || /YOUR-STAYTRIP|example\.(com|org|net)|your-real-domain/i.test(configured);

  // Fail early instead of allowing an EAS build with an unlinked Expo project.
  if (isBuild && !easProjectId) {
    throw new Error('Set EAS_PROJECT_ID (the Expo project UUID) before an EAS or production build.');
  }

  if (isPlaceholder) {
    if (isBuild) throw new Error('Set EXPO_PUBLIC_API_BASE_URL to the real HTTPS server origin before an EAS or production build.');
    return { ...base.expo, ...config, extra: { ...(base.expo.extra || {}), ...(config.extra || {}), apiBaseUrl: '', eas: { ...((base.expo.extra || {}).eas || {}), projectId: easProjectId } } };
  }

  let parsed;
  try { parsed = new URL(configured); } catch { throw new Error('EXPO_PUBLIC_API_BASE_URL must be a valid HTTPS origin.'); }
  if (parsed.protocol !== 'https:' || parsed.origin !== configured || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL must be a clean HTTPS origin with no path, query or credentials.');
  }
  return { ...base.expo, ...config, extra: { ...(base.expo.extra || {}), ...(config.extra || {}), apiBaseUrl: configured, eas: { ...((base.expo.extra || {}).eas || {}), projectId: easProjectId } } };
};