import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { existsSync, mkdirSync, chmodSync, lstatSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGE_OPTIONS, LANGUAGE_CODES, hasFullWebTranslation, hasFullMobileTranslation } from './public/i18n.js';
import { createHmac, createHash, createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { processListingImage } from './lib/image-sanitize.js';
import { expandCrossLanguageSearch, normalizeCrossLanguageText } from './lib/cross-language-search.js';
import { LISTING_TYPE_VALUES, listingTypesForCategory, listingMatchesCategory } from './public/categories.js';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 64 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_LISTING_IMAGES = 8;
const SESSION_SECONDS = 60 * 60 * 12;
const LISTING_TYPES = new Set(LISTING_TYPE_VALUES);
const DEAL_TYPES = new Set(['sale', 'long_rent', 'short_rent', 'weekly', 'monthly']);
const LISTING_STATUSES = new Set(['pending', 'approved', 'rejected', 'paused']);

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buffer) {
  let bits = 0, value = 0, output = '';
  for (const byte of buffer) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}
function base32Decode(input) {
  let bits = 0, value = 0; const out = [];
  for (const char of String(input).toUpperCase().replace(/=+$/,'')) { const index = BASE32_ALPHABET.indexOf(char); if (index < 0) throw new Error('Invalid base32 secret'); value = (value << 5) | index; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export function generateTotpCode(secret, time = Date.now()) {
  const counter = Math.floor(time / 30000); const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', base32Decode(secret)).update(msg).digest(); const offset = digest[digest.length - 1] & 15;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff; return String(binary % 1000000).padStart(6,'0');
}
function matchingFreshTotpStep(secret, code, lastStep = -1, time = Date.now()) {
  if (!/^\d{6}$/.test(String(code || ''))) return null;
  const currentStep = Math.floor(time / 30000);
  for (const drift of [-1, 0, 1]) {
    const step = currentStep + drift;
    if (step > Number(lastStep) && safeEqual(generateTotpCode(secret, step * 30000), String(code))) return step;
  }
  return null;
}
function encryptTotpSecret(secret, key) {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key, iv); const encrypted = Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
  return [iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
function decryptTotpSecret(value, key) {
  const [iv,tag,data] = String(value || '').split('.'); if (!iv || !tag || !data) throw new Error('Invalid encrypted TOTP secret');
  const decipher = createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url')); decipher.setAuthTag(Buffer.from(tag,'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]).toString('utf8');
}

function cleanString(value, max = 500) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}
function validISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeListingText(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
export function containsPublicContactDetails(value) {
  const text = String(value || '');
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text);
  const url = /(?:https?:\/\/|www\.)\S+/i.test(text);
  const phoneCandidates = text.match(/\+?\d[\d\s().-]{7,}\d/g) || [];
  const phone = phoneCandidates.some(candidate => (candidate.match(/\d/g) || []).length >= 9);
  const directContact = /\b(?:zalo|whatsapp|telegram|viber|wechat|line\s*id|facebook\.com|instagram\.com|t\.me)\b/i.test(text);
  return email || url || phone || directContact;
}
function listingRiskFlags({ title, description }) {
  const text = `${title} ${description}`;
  const normalized = normalizeListingText(text);
  const flags = [];
  const urlCount = (text.match(/https?:\/\/|www\./gi) || []).length;
  if (urlCount >= 3) flags.push({ type: 'excessive_links', details: `Tin chứa ${urlCount} liên kết; cần kiểm tra liên kết ngoài.` });
  const riskyPhrases = [
    /chuyen khoan truoc khi xem/,
    /dat coc truoc khi xem/,
    /khong can xem nha.*dat coc/,
    /gui tien giu cho ngay/,
    /cam ket loi nhuan.*100%/
  ];
  if (riskyPhrases.some(pattern => pattern.test(normalized))) {
    flags.push({ type: 'payment_pressure', details: 'Nội dung có cụm từ thúc ép chuyển tiền/đặt cọc trước khi xem; cần kiểm tra thủ công.' });
  }
  if (/(.)\1{11,}/u.test(text)) flags.push({ type: 'repeated_characters', details: 'Nội dung có chuỗi ký tự lặp bất thường.' });
  return flags;
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}
function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
function passwordMatches(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64).toString('hex');
  return safeEqual(candidate, hash);
}
function json(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}
function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
      catch { /* Ignore malformed cookie values; authentication will fail closed. */ }
    }
  }
  return out;
}
function makeSession(user, secret) {
  const payload = Buffer.from(JSON.stringify({ id: user.id, version: Number(user.session_version || 0), exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })).toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function readSession(token, secret) {
  if (!token || typeof token !== 'string' || token.length > 2048) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(signature, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!Number.isInteger(data.id) || !Number.isInteger(data.version) || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch { return null; }
}
function cookieHeader(value, secure) {
  return `gh_session=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}${secure ? '; Secure' : ''}`;
}
function clearCookieHeader(secure) {
  return `gh_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
}
function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        return; // Continue draining without retaining the oversized body.
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      if (!chunks.length) return resolve({});
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON object required');
        resolve(value);
      } catch { reject(Object.assign(new Error('Invalid JSON body'), { status: 400 })); }
    });
    req.on('error', error => { if (!tooLarge) reject(error); });
  });
}

function safeListing(row) {
  if (!row) return null;
  return {
    id: row.id, ownerUserId: row.user_id || null, title: row.title, description: row.description,
    type: row.type, deal: row.deal, price: row.price, currency: row.currency,
    countryCode: row.country_code, countryName: row.country_name,
    city: row.city, area: row.area, bedrooms: row.bedrooms,
    areaSqm: row.area_sqm, originalLanguage: row.original_language,
    status: row.status, isDemo: Boolean(row.is_demo), featured: Boolean(row.featured), createdAt: row.created_at,
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude), longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    images: (() => { try { const value = JSON.parse(row.images_json || '[]'); return Array.isArray(value) ? value.slice(0, MAX_LISTING_IMAGES) : []; } catch { return []; } })(), ownerIdentityStatus: row.owner_identity_status || 'unverified', ownershipVerificationStatus: row.ownership_verification_status || 'unverified', agentAuthorizationStatus: row.agent_authorization_status || 'unverified'
  };
}

function safePublicListing(row) {
  const listing = safeListing(row);
  if (!listing) return null;
  const publicText = [listing.title,listing.description,listing.city,listing.area,listing.countryName].join('\n');
  if (containsPublicContactDetails(publicText)) {
    listing.title = 'Thông tin liên hệ đang được ẩn để bảo vệ người dùng';
    listing.description = 'Nội dung tin đang được rà soát vì có thể chứa thông tin liên hệ công khai. Vui lòng không chia sẻ dữ liệu cá nhân qua nội dung tin đăng.';
    listing.city = 'Vị trí đang được rà soát';
    listing.area = '';
    listing.countryName = 'Thông tin đang được rà soát';
  }
  return listing;
}

export function createApp(options = {}) {
  const clockNow = typeof options.now === 'function' ? options.now : Date.now;
  const runtimeEnv = options.nodeEnv || process.env.NODE_ENV || 'development';
  const isProduction = runtimeEnv === 'production';
  const configuredSecret = options.sessionSecret ?? process.env.SESSION_SECRET;
  const adminEmail = cleanString(options.adminEmail ?? process.env.ADMIN_EMAIL, 254).toLowerCase();
  const adminPassword = options.adminPassword ?? process.env.ADMIN_PASSWORD;
  const publicOrigin = options.publicOrigin ?? process.env.PUBLIC_ORIGIN ?? '';
  const emailWebhookUrl = options.emailWebhookUrl ?? process.env.EMAIL_WEBHOOK_URL ?? '';
  const emailWebhookSecret = options.emailWebhookSecret ?? process.env.EMAIL_WEBHOOK_SECRET ?? '';
  const translationProviderUrl = options.translationProviderUrl ?? process.env.TRANSLATION_PROVIDER_URL ?? '';
  const translationApiKey = options.translationApiKey ?? process.env.TRANSLATION_API_KEY ?? '';
  const translationProvider = options.translationProvider;
  const paymentProviderUrl = options.paymentProviderUrl ?? process.env.PAYMENT_PROVIDER_URL ?? '';
  const paymentProviderSecret = options.paymentProviderSecret ?? process.env.PAYMENT_PROVIDER_SECRET ?? '';
  const paymentWebhookSecret = options.paymentWebhookSecret ?? process.env.PAYMENT_WEBHOOK_SECRET ?? '';
  const identityProviderUrl = options.identityProviderUrl ?? process.env.IDENTITY_PROVIDER_URL ?? '';
  const identityProviderSecret = options.identityProviderSecret ?? process.env.IDENTITY_PROVIDER_SECRET ?? '';
  const expoPushEnabled = String(options.expoPushEnabled ?? process.env.EXPO_PUSH_ENABLED ?? '').toLowerCase() === 'true';
  const feedImportSecret = options.feedImportSecret ?? process.env.FEED_IMPORT_SECRET ?? '';
  const feedAllowedSources = new Set(String(options.feedAllowedSources ?? process.env.FEED_ALLOWED_SOURCES ?? '').split(',').map(x => cleanString(x, 40).toLowerCase()).filter(Boolean));
  const aiMatchingProviderUrl = options.aiMatchingProviderUrl ?? process.env.AI_MATCHING_PROVIDER_URL ?? '';
  const aiMatchingProviderSecret = options.aiMatchingProviderSecret ?? process.env.AI_MATCHING_PROVIDER_SECRET ?? '';
  const geocodeProvider = options.geocodeProvider;
  const geocodeCache = new Map();
  let geocodeNextAllowedAt = 0;
  let geocodeQueue = Promise.resolve();
  const geocodingContact = options.geocodingContact ?? process.env.GEOCODING_CONTACT ?? '';
  const trustProxy = options.trustProxy ?? String(process.env.TRUST_PROXY || '').toLowerCase() === 'true';
  const isPlaceholder = value => /(?:replace[-_ ]?with|change[-_ ]?me|placeholder|generate|insert[-_ ]|example\.com|your[-_ ])/i.test(String(value || ''));
  const isStrongSecret = value => typeof value === 'string' && value.length >= 32 && new Set(value).size >= 12 && !isPlaceholder(value);

  if (isProduction) {
    if (!isStrongSecret(configuredSecret)) throw new Error('Production requires a unique random SESSION_SECRET of at least 32 characters; example placeholders are rejected.');
    if (!validEmail(adminEmail) || /(?:^|\.)(?:example\.com|example|test|invalid)$/i.test(adminEmail.split('@')[1] || '') || typeof adminPassword !== 'string' || adminPassword.length < 14 || isPlaceholder(adminPassword)) throw new Error('Production requires a real ADMIN_EMAIL and a unique ADMIN_PASSWORD of at least 14 characters; example placeholders are rejected.');
    let parsedOrigin;
    try { parsedOrigin = new URL(publicOrigin); } catch { throw new Error('Production requires PUBLIC_ORIGIN set to the public HTTPS origin.'); }
    if (parsedOrigin.protocol !== 'https:' || parsedOrigin.origin !== publicOrigin || parsedOrigin.username || parsedOrigin.password || isPlaceholder(publicOrigin) || /(?:^|\.)(?:example|test|invalid)$/i.test(parsedOrigin.hostname)) throw new Error('PUBLIC_ORIGIN must be a clean HTTPS origin without credentials or a path.');
    if (!trustProxy) throw new Error('Production requires TRUST_PROXY=true because TLS and client-IP forwarding must be handled by a trusted reverse proxy.');
    if ((!emailWebhookUrl || isPlaceholder(emailWebhookUrl) || !isStrongSecret(emailWebhookSecret) || emailWebhookSecret === configuredSecret) && typeof options.emailSender !== 'function') throw new Error('Production requires a trusted email webhook URL and a unique EMAIL_WEBHOOK_SECRET of at least 32 characters; registration cannot work without email delivery.');
    if (emailWebhookUrl) {
      let parsedEmailWebhook;
      try { parsedEmailWebhook = new URL(emailWebhookUrl); } catch { throw new Error('EMAIL_WEBHOOK_URL must be a valid HTTPS URL.'); }
      if (parsedEmailWebhook.protocol !== 'https:' || parsedEmailWebhook.username || parsedEmailWebhook.password || parsedEmailWebhook.hash || /(?:^|\.)(?:example|test|invalid)$/i.test(parsedEmailWebhook.hostname)) throw new Error('EMAIL_WEBHOOK_URL must use HTTPS and must not contain credentials or a fragment.');
    }
  }

  const dbPath = options.dbPath || process.env.DB_PATH || path.join(__dirname, 'data', 'global-home.sqlite');
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: isProduction ? 0o700 : 0o755 });
    if (isProduction) {
      try { chmodSync(dir, 0o700); } catch { throw new Error('Production database directory permissions could not be restricted to 0700.'); }
      if (existsSync(dbPath)) {
        const fileInfo = lstatSync(dbPath);
        if (!fileInfo.isFile() || fileInfo.isSymbolicLink()) throw new Error('Production DB_PATH must be a regular file, not a symlink or special file.');
      }
    }
  }
  const uploadDir = options.uploadDir || process.env.UPLOAD_DIR || path.join(path.dirname(dbPath === ':memory:' ? path.join(__dirname,'data','memory.sqlite') : dbPath), 'uploads');
  mkdirSync(uploadDir, { recursive: true, mode: isProduction ? 0o700 : 0o755 });
  if (isProduction) { const uploadInfo=lstatSync(uploadDir); if (!uploadInfo.isDirectory() || uploadInfo.isSymbolicLink()) throw new Error('UPLOAD_DIR must be a regular directory, not a symlink.'); try { chmodSync(uploadDir,0o700); } catch { throw new Error('Upload directory permissions could not be restricted to 0700.'); } }
  const db = new DatabaseSync(dbPath);
  // Use the application clock consistently for reservation holds and date validation.
  // Expired holds release inventory but payment intents remain pending so a late successful
  // provider webhook can still be detected and routed to the refund-required path.
  const bookingNowSql = () => new Date(clockNow()).toISOString().replace('T', ' ').slice(0, 19);
  const expirePendingBookings = () => db.prepare("UPDATE bookings SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE status='pending_payment' AND hold_expires_at<>'' AND hold_expires_at<=?").run(bookingNowSql()).changes;
  if (isProduction && dbPath !== ':memory:') {
    try { chmodSync(dbPath, 0o600); } catch { db.close(); throw new Error('Production database file permissions could not be restricted to 0600.'); }
  }
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
      session_version INTEGER NOT NULL DEFAULT 0,
      admin_totp_secret_enc TEXT NOT NULL DEFAULT '',
      admin_totp_pending_enc TEXT NOT NULL DEFAULT '',
      admin_totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK(admin_totp_enabled IN (0,1)),
      admin_totp_recovery_hashes TEXT NOT NULL DEFAULT '[]',
      admin_totp_last_step INTEGER NOT NULL DEFAULT -1,
      email_verified_at TEXT NOT NULL DEFAULT '',
      identity_verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK(identity_verification_status IN ('unverified','pending','verified','rejected')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS country_policies (
      country_code TEXT PRIMARY KEY,
      country_name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
      reviewer TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL DEFAULT '',
      policy_version TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      type TEXT NOT NULL,
      deal TEXT NOT NULL,
      price REAL NOT NULL,
      currency TEXT NOT NULL,
      country_code TEXT NOT NULL,
      country_name TEXT NOT NULL,
      city TEXT NOT NULL,
      area TEXT NOT NULL DEFAULT '',
      bedrooms INTEGER NOT NULL DEFAULT 0,
      area_sqm REAL NOT NULL DEFAULT 0,
      latitude REAL,
      longitude REAL,
      images_json TEXT NOT NULL DEFAULT '[]',
      original_language TEXT NOT NULL DEFAULT 'vi',
      status TEXT NOT NULL DEFAULT 'pending',
      is_demo INTEGER NOT NULL DEFAULT 0,
      ownership_verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK(ownership_verification_status IN ('unverified','pending','verified','rejected')),
      agent_authorization_status TEXT NOT NULL DEFAULT 'unverified' CHECK(agent_authorization_status IN ('unverified','pending','verified','rejected')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id),
      user_id INTEGER REFERENCES users(id),
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS favorites (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id, listing_id)
    );
    CREATE TABLE IF NOT EXISTS saved_searches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      query_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS auth_email_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK(purpose IN ('verify_email','password_reset')),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      used_at INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_auth_email_tokens_user ON auth_email_tokens(user_id,purpose,used_at,expires_at);
    CREATE INDEX IF NOT EXISTS idx_listings_search ON listings(status, country_code, city, type, deal);
    CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
    CREATE INDEX IF NOT EXISTS idx_reports_listing_user_status ON reports(listing_id,user_id,status);
    CREATE TABLE IF NOT EXISTS moderation_flags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      flag_type TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','dismissed')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(listing_id,flag_type)
    );
    CREATE INDEX IF NOT EXISTS idx_moderation_flags_status ON moderation_flags(status,created_at);
    CREATE TABLE IF NOT EXISTS verification_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id INTEGER REFERENCES listings(id) ON DELETE CASCADE,
      verification_type TEXT NOT NULL CHECK(verification_type IN ('identity','ownership','agent_authorization')),
      document_type TEXT NOT NULL,
      applicant_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','more_info')),
      admin_note TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id),
      reviewed_at TEXT NOT NULL DEFAULT '',
      withdrawn_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_verification_requests_status ON verification_requests(status,created_at);
    CREATE TABLE IF NOT EXISTS verification_access_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      verification_request_id INTEGER NOT NULL,
      actor_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK(action IN ('admin_viewed','owner_withdrew')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_verification_access_request ON verification_access_logs(verification_request_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(listing_id,buyer_id),
      CHECK(buyer_id <> owner_id)
    );
    CREATE INDEX IF NOT EXISTS idx_conversations_buyer ON conversations(buyer_id,updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conversations_owner ON conversations(owner_id,updated_at DESC);
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id,id);
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
      message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('new_message')),
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      read_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id,read_at,created_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS conversation_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(blocker_id,blocked_user_id,conversation_id),
      CHECK(blocker_id <> blocked_user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_conversation_blocks_lookup ON conversation_blocks(conversation_id,blocked_user_id);
    CREATE TABLE IF NOT EXISTS user_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(blocker_id,blocked_user_id),
      CHECK(blocker_id <> blocked_user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_blocks_blocker ON user_blocks(blocker_id,blocked_user_id);
    CREATE TABLE IF NOT EXISTS conversation_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reported_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','dismissed')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reviewed_at TEXT,
      UNIQUE(conversation_id,reporter_id,message_id,reason)
    );
    CREATE INDEX IF NOT EXISTS idx_conversation_reports_status ON conversation_reports(status,created_at);
    -- SQLite UNIQUE constraints treat NULL values as distinct. This trigger closes
    -- the duplicate-report gap for reports that do not target a specific message.
    CREATE TRIGGER IF NOT EXISTS trg_conversation_reports_prevent_null_message_duplicates
    BEFORE INSERT ON conversation_reports
    WHEN NEW.message_id IS NULL AND EXISTS (
      SELECT 1 FROM conversation_reports
      WHERE conversation_id=NEW.conversation_id
        AND reporter_id=NEW.reporter_id
        AND message_id IS NULL
        AND reason=NEW.reason
    )
    BEGIN
      SELECT RAISE(ABORT, 'duplicate conversation report');
    END;
    CREATE TABLE IF NOT EXISTS reputation_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      reviewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reviewee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','hidden')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reviewed_at TEXT,
      UNIQUE(conversation_id,reviewer_id),
      CHECK(reviewer_id <> reviewee_id)
    );
    CREATE INDEX IF NOT EXISTS idx_reputation_reviews_public ON reputation_reviews(reviewee_id,status,created_at DESC);
    CREATE TABLE IF NOT EXISTS reputation_review_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      review_id INTEGER NOT NULL REFERENCES reputation_reviews(id) ON DELETE CASCADE,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','dismissed')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reviewed_at TEXT,
      UNIQUE(review_id,reporter_id)
    );
    CREATE INDEX IF NOT EXISTS idx_reputation_review_reports_status ON reputation_review_reports(status,created_at);
    CREATE TABLE IF NOT EXISTS privacy_deletion_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','cancelled','completed')),
      requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      scheduled_for TEXT NOT NULL,
      completed_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_privacy_deletion_due ON privacy_deletion_requests(status,scheduled_for);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_privacy_one_pending_deletion ON privacy_deletion_requests(user_id) WHERE status='pending';
    CREATE TABLE IF NOT EXISTS promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL CHECK(plan_code IN ('boost7','boost14','boost30')),
      duration_days INTEGER NOT NULL CHECK(duration_days IN (7,14,30)),
      amount REAL NOT NULL CHECK(amount > 0),
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL DEFAULT 'pending_payment' CHECK(status IN ('pending_payment','paid','cancelled')),
      expires_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_promotions_listing ON promotions(listing_id,status,expires_at);
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_user_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at DESC,id DESC);
  `);

  // Marketplace transaction and integration tables. These are provider-neutral; no external
  // payment, identity, translation, or listing provider is considered active until configured.
  db.exec(`
    CREATE TABLE IF NOT EXISTS translation_cache (
      cache_key TEXT PRIMARY KEY,
      translated_text TEXT NOT NULL,
      source_language TEXT NOT NULL,
      target_language TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      preferred_language TEXT NOT NULL DEFAULT '',
      auto_translate INTEGER NOT NULL DEFAULT 0 CHECK(auto_translate IN (0,1)),
      translation_external_consent INTEGER NOT NULL DEFAULT 0 CHECK(translation_external_consent IN (0,1)),
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS availability_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      block_type TEXT NOT NULL DEFAULT 'unavailable' CHECK(block_type IN ('unavailable','available')),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK(start_date < end_date)
    );
    CREATE INDEX IF NOT EXISTS idx_availability_listing_dates ON availability_blocks(listing_id,start_date,end_date);
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id),
      guest_id INTEGER NOT NULL REFERENCES users(id),
      owner_id INTEGER NOT NULL REFERENCES users(id),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      guest_count INTEGER NOT NULL CHECK(guest_count BETWEEN 1 AND 30),
      total_amount REAL NOT NULL CHECK(total_amount > 0),
      currency TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_payment' CHECK(status IN ('pending_payment','confirmed','cancelled','expired')),
      hold_expires_at TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(guest_id,idempotency_key),
      CHECK(start_date < end_date), CHECK(guest_id <> owner_id)
    );
    CREATE INDEX IF NOT EXISTS idx_bookings_overlap ON bookings(listing_id,status,start_date,end_date);
    CREATE TABLE IF NOT EXISTS payment_intents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      provider TEXT NOT NULL,
      provider_reference TEXT NOT NULL DEFAULT '',
      checkout_url TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      currency TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'created' CHECK(status IN ('created','pending','paid','failed','refunded')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_payment_intents_booking ON payment_intents(booking_id,status);
    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      event_id TEXT PRIMARY KEY,
      received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS push_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expo_push_token TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL CHECK(platform IN ('ios','android','web')),
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_push_devices_user ON push_devices(user_id);
    CREATE TABLE IF NOT EXISTS provider_verification_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      verification_request_id INTEGER NOT NULL REFERENCES verification_requests(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_reference TEXT NOT NULL DEFAULT '',
      redirect_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'created' CHECK(status IN ('created','pending','verified','rejected','error')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS external_feed_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_code TEXT NOT NULL,
      external_id TEXT NOT NULL,
      listing_id INTEGER REFERENCES listings(id) ON DELETE SET NULL,
      source_url TEXT NOT NULL DEFAULT '',
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(source_code,external_id)
    );
  `);

  // Enforce one active checkout attempt per booking, including legacy databases.
  db.exec(`
    UPDATE payment_intents SET status='failed', updated_at=CURRENT_TIMESTAMP
    WHERE status IN ('created','pending')
      AND id NOT IN (SELECT MAX(id) FROM payment_intents WHERE status IN ('created','pending') GROUP BY booking_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_intents_one_active_per_booking
      ON payment_intents(booking_id) WHERE status IN ('created','pending');
  `);

  // Backward-compatible schema migration for databases created before session revocation.
  const bookingColumns = db.prepare('PRAGMA table_info(bookings)').all().map(column => column.name);
  if (!bookingColumns.includes('hold_expires_at')) db.exec("ALTER TABLE bookings ADD COLUMN hold_expires_at TEXT NOT NULL DEFAULT ''");
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map(column => column.name);
  if (!userColumns.includes('session_version')) db.exec('ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0');
  if (!userColumns.includes('admin_totp_secret_enc')) db.exec("ALTER TABLE users ADD COLUMN admin_totp_secret_enc TEXT NOT NULL DEFAULT ''");
  if (!userColumns.includes('admin_totp_pending_enc')) db.exec("ALTER TABLE users ADD COLUMN admin_totp_pending_enc TEXT NOT NULL DEFAULT ''");
  if (!userColumns.includes('admin_totp_enabled')) db.exec('ALTER TABLE users ADD COLUMN admin_totp_enabled INTEGER NOT NULL DEFAULT 0');
  if (!userColumns.includes('admin_totp_recovery_hashes')) db.exec("ALTER TABLE users ADD COLUMN admin_totp_recovery_hashes TEXT NOT NULL DEFAULT '[]'");
  if (!userColumns.includes('admin_totp_last_step')) db.exec('ALTER TABLE users ADD COLUMN admin_totp_last_step INTEGER NOT NULL DEFAULT -1');
  if (!userColumns.includes('email_verified_at')) {
    db.exec("ALTER TABLE users ADD COLUMN email_verified_at TEXT NOT NULL DEFAULT ''");
    // Preserve access for accounts created before email verification existed.
    db.exec("UPDATE users SET email_verified_at=CURRENT_TIMESTAMP WHERE email_verified_at=''");
  }
  if (!userColumns.includes('identity_verification_status')) db.exec("ALTER TABLE users ADD COLUMN identity_verification_status TEXT NOT NULL DEFAULT 'unverified'");
  const listingColumns = db.prepare('PRAGMA table_info(listings)').all().map(column => column.name);
  if (!listingColumns.includes('ownership_verification_status')) db.exec("ALTER TABLE listings ADD COLUMN ownership_verification_status TEXT NOT NULL DEFAULT 'unverified'");
  if (!listingColumns.includes('agent_authorization_status')) db.exec("ALTER TABLE listings ADD COLUMN agent_authorization_status TEXT NOT NULL DEFAULT 'unverified'");
  if (!listingColumns.includes('latitude')) db.exec('ALTER TABLE listings ADD COLUMN latitude REAL');
  if (!listingColumns.includes('longitude')) db.exec('ALTER TABLE listings ADD COLUMN longitude REAL');
  if (!listingColumns.includes('images_json')) db.exec("ALTER TABLE listings ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]'");
  const conversationColumns = db.prepare('PRAGMA table_info(conversations)').all().map(column => column.name);
  if (!conversationColumns.includes('buyer_completed_at')) db.exec("ALTER TABLE conversations ADD COLUMN buyer_completed_at TEXT NOT NULL DEFAULT ''");
  if (!conversationColumns.includes('owner_completed_at')) db.exec("ALTER TABLE conversations ADD COLUMN owner_completed_at TEXT NOT NULL DEFAULT ''");
  if (!conversationColumns.includes('completed_at')) db.exec("ALTER TABLE conversations ADD COLUMN completed_at TEXT NOT NULL DEFAULT ''");
  const verificationColumns = db.prepare('PRAGMA table_info(verification_requests)').all().map(column => column.name);
  if (!verificationColumns.includes('withdrawn_at')) db.exec("ALTER TABLE verification_requests ADD COLUMN withdrawn_at TEXT NOT NULL DEFAULT ''");
  db.exec("DROP INDEX IF EXISTS idx_verification_requests_one_pending");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_verification_requests_one_pending ON verification_requests(user_id,verification_type,IFNULL(listing_id,0)) WHERE status='pending' AND withdrawn_at=''");

  // Data-minimization housekeeping: expire one-time auth tokens after a 30-day audit buffer
  // and verification-access metadata after 24 months. Financial/admin audit records are retained.
  const retentionNow = clockNow();
  db.prepare("DELETE FROM auth_email_tokens WHERE (expires_at>0 AND expires_at<?) OR (used_at>0 AND used_at<?)").run(retentionNow - 30*24*60*60*1000, retentionNow - 30*24*60*60*1000);
  db.prepare("DELETE FROM verification_access_logs WHERE created_at < datetime('now','-24 months')").run();

  const count = db.prepare('SELECT COUNT(*) AS n FROM listings').get().n;
  if (count === 0) {
    const seed = db.prepare(`INSERT INTO listings
      (user_id,title,description,type,deal,price,currency,country_code,country_name,city,area,bedrooms,area_sqm,original_language,status,is_demo)
      VALUES (NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,'approved',1)`);
    const demos = [
      ['Căn hộ mẫu gần trung tâm','Dữ liệu minh họa, không phải bất động sản có thật. Dùng để xem bố cục tin đăng.','apartment','long_rent',8500000,'VND','VN','Việt Nam','Cần Thơ','Ninh Kiều',2,65,'vi'],
      ['Small studio sample','Demo data only. This is not a real or available property.','apartment','monthly',650,'EUR','DE','Germany','Berlin','Mitte',1,32,'en'],
      ['Phòng ở mẫu','Dữ liệu minh họa, không phải phòng cho thuê thật.','room','monthly',2500000,'VND','VN','Việt Nam','An Giang','Long Xuyên',1,20,'vi'],
      ['Villa sample for short stays','Demo data only. Not a real accommodation offer or booking.','villa','short_rent',120,'USD','TH','Thailand','Chiang Mai','Old City',3,140,'en'],
      ['Đất mẫu để minh họa','Dữ liệu minh họa, không phải lô đất có thật.','land','sale',1200000000,'VND','VN','Việt Nam','Đà Nẵng','Hòa Vang',0,100,'vi']
    ];
    for (const d of demos) seed.run(...d);
  }

  if (adminEmail && validEmail(adminEmail) && typeof adminPassword === 'string' && adminPassword.length >= 14) {
    const existing = db.prepare('SELECT id,role FROM users WHERE email = ?').get(adminEmail);
    if (!existing) db.prepare('INSERT INTO users(email,display_name,password_hash,role) VALUES(?,?,?,?)')
      .run(adminEmail, 'GLOBAL HOME Admin', passwordHash(adminPassword), 'admin');
    else if (isProduction && existing.role !== 'admin') throw new Error('ADMIN_EMAIL already belongs to a non-admin account. Use a dedicated administrator email.');
    db.prepare("UPDATE users SET email_verified_at=COALESCE(NULLIF(email_verified_at,''),CURRENT_TIMESTAMP) WHERE email=?").run(adminEmail);
  }

  const secret = configuredSecret || randomBytes(32).toString('hex');
  async function deliverEmail(message) {
    if (typeof options.emailSender === 'function') return Boolean(await options.emailSender(message));
    if (!emailWebhookUrl || !emailWebhookSecret) return false;
    let target;
    try { target = new URL(emailWebhookUrl); } catch { return false; }
    if (runtimeEnv === 'production' && target.protocol !== 'https:') return false;
    try {
      const response = await fetch(target, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${emailWebhookSecret}` },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(10000)
      });
      return response.ok;
    } catch { return false; }
  }
  function issueEmailToken(userId, purpose, lifetimeMs) {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const now = Date.now();
    db.prepare('DELETE FROM auth_email_tokens WHERE expires_at<? OR (used_at>0 AND used_at<?)').run(now-24*60*60*1000,now-24*60*60*1000);
    db.prepare('UPDATE auth_email_tokens SET used_at=? WHERE user_id=? AND purpose=? AND used_at=0').run(now,userId,purpose);
    db.prepare('INSERT INTO auth_email_tokens(user_id,purpose,token_hash,expires_at) VALUES(?,?,?,?)').run(userId,purpose,tokenHash,now+lifetimeMs);
    return token;
  }
  const totpEncryptionKey = createHash('sha256').update(`GLOBAL_HOME_ADMIN_TOTP:${secret}`).digest();
  const secureCookie = (options.nodeEnv || process.env.NODE_ENV) === 'production';
  const rateBuckets = new Map();
  // Equalize failed-login work so unknown emails are not trivially distinguishable.
  const dummyPasswordHash = passwordHash(randomBytes(32).toString('hex'));
  function consumeRateBucket(bucketKey, max, windowMs) {
    const now = Date.now();
    let entry = rateBuckets.get(bucketKey);
    if (!entry || now > entry.until) {
      if (rateBuckets.size >= 10000) {
        for (const [k, v] of rateBuckets) if (now > v.until) rateBuckets.delete(k);
        if (rateBuckets.size >= 10000) return false;
      }
      rateBuckets.set(bucketKey, { count: 1, until: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= max;
  }
  function clientIp(req) {
    if (trustProxy) {
      // The reverse proxy MUST overwrite X-Real-IP and the app port must not be
      // reachable directly from the public network when TRUST_PROXY=true.
      const forwarded = req.headers['x-real-ip'];
      if (typeof forwarded === 'string' && isIP(forwarded.trim())) return forwarded.trim();
    }
    return req.socket.remoteAddress || 'unknown';
  }
  function rateLimit(req, key, max = 12, windowMs = 15 * 60 * 1000) {
    return consumeRateBucket(`${key}:${clientIp(req)}`, max, windowMs);
  }
  // Global-per-process subject limits complement per-IP buckets without retaining raw emails/tokens.
  // Multi-instance deployments need a shared rate-limit store to preserve these limits across instances.
  function rateLimitSubject(req, namespace, subject, max, windowMs) {
    const normalized = String(subject || '').trim().toLowerCase();
    if (!normalized) return false;
    const digest = createHash('sha256').update(normalized).digest('hex').slice(0, 24);
    return consumeRateBucket(`${namespace}:${digest}`, max, windowMs);
  }
  function currentUser(req) {
    const token = parseCookies(req.headers.cookie).gh_session;
    const session = readSession(token, secret);
    if (!session) return null;
    const found = db.prepare('SELECT id,email,display_name,role,session_version FROM users WHERE id=?').get(session.id);
    return found && found.session_version === session.version ? found : null;
  }
  function requireUser(user) {
    if (!user) throw Object.assign(new Error('Bạn cần đăng nhập.'), { status: 401, code: 'AUTH_REQUIRED' });
  }
  function requireAdmin(user) {
    requireUser(user);
    if (user.role !== 'admin') throw Object.assign(new Error('Bạn không có quyền quản trị.'), { status: 403, code: 'ADMIN_REQUIRED' });
  }
  function recordAdminAction(admin, action, entityType, entityId, details = '') {
    db.prepare('INSERT INTO admin_audit_logs(admin_user_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)')
      .run(admin?.id || null, action, entityType, Number.isInteger(entityId) ? entityId : null, cleanString(details, 500));
  }
  function enabledPolicy(code) {
    const row = db.prepare('SELECT * FROM country_policies WHERE country_code=? AND enabled=1').get(code);
    if (!row) return false;
    return Boolean(row.expires_at && row.expires_at >= new Date().toISOString().slice(0, 10));
  }
  function stateLanguageForMatching(user, database) { if(!user)return 'en'; return database.prepare('SELECT preferred_language FROM user_preferences WHERE user_id=?').get(user.id)?.preferred_language || 'en'; }

  async function callConfiguredProvider(endpoint, secret, payload, timeout = 15000) {
    let target;
    try { target = new URL(endpoint); } catch { throw Object.assign(new Error('Provider URL chưa được cấu hình hợp lệ.'), { status: 503, code: 'PROVIDER_NOT_CONFIGURED' }); }
    if (target.protocol !== 'https:' || target.username || target.password || target.hash) throw Object.assign(new Error('Provider phải dùng HTTPS và URL không chứa thông tin đăng nhập.'), { status: 503, code: 'PROVIDER_URL_INVALID' });
    const response = await fetch(target, { method:'POST', headers:{'Content-Type':'application/json', ...(secret ? {'Authorization':`Bearer ${secret}`} : {})}, body:JSON.stringify(payload), redirect:'error', signal:AbortSignal.timeout(timeout) });
    const data = await response.json().catch(()=>({}));
    if (!response.ok) throw Object.assign(new Error(`Provider trả HTTP ${response.status}.`), { status:502, code:'PROVIDER_REQUEST_FAILED' });
    return data;
  }
  async function sendExpoPush(userId, title, body, data = {}) {
    if (!expoPushEnabled) return { sent: false, reason: 'disabled' };
    const devices = db.prepare('SELECT id,expo_push_token FROM push_devices WHERE user_id=?').all(userId);
    if (!devices.length) return { sent: false, reason: 'no_registered_device' };
    let accepted = 0, rejected = 0, removed = 0;
    for (let offset = 0; offset < devices.length; offset += 100) {
      const batch = devices.slice(offset, offset + 100);
      const messages = batch.map(device => ({ to: device.expo_push_token, title: String(title).slice(0, 120), body: String(body).slice(0, 500), data }));
      try {
        const response = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(messages), redirect: 'error', signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) { rejected += batch.length; continue; }
        const result = await response.json();
        const tickets = Array.isArray(result.data) ? result.data : [];
        for (let i = 0; i < batch.length; i++) {
          const ticket = tickets[i];
          if (ticket?.status === 'ok') accepted++;
          else {
            rejected++;
            if (ticket?.details?.error === 'DeviceNotRegistered') removed += db.prepare('DELETE FROM push_devices WHERE id=?').run(batch[i].id).changes;
          }
        }
      } catch { rejected += batch.length; }
    }
    return { sent: accepted > 0, accepted, rejected, removedInvalidDevices: removed };
  }

  async function handler(req, res) {
    let url;
    let pathname;
    try {
      url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return json(res,400,{error:'Đường dẫn yêu cầu không hợp lệ.'});
    }
    const user = currentUser(req);
    const headers = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' https://esm.sh; style-src 'self' https://unpkg.com; img-src 'self' data: blob: https://unpkg.com https://tile.openstreetmap.org; connect-src 'self' https://esm.sh https://tile.openstreetmap.org; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; frame-src https://www.openstreetmap.org"
    };
    if (secureCookie) headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
    if (req.method === 'OPTIONS') { res.writeHead(204, headers); return res.end(); }
    if (pathname.startsWith('/api/')) {
      const isMutation = !['GET','HEAD','OPTIONS'].includes(req.method);
      if (secureCookie && isMutation && (!req.headers.origin || req.headers.origin !== publicOrigin)) {
        return json(res, 403, { error: 'Origin not allowed or missing' }, headers);
      }
      if (!secureCookie && req.headers.origin && req.headers.host && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        return json(res, 403, { error: 'Origin not allowed' }, headers);
      }
      try {
        if (req.method === 'GET' && pathname === '/api/health') { const dbCheck = db.prepare('PRAGMA quick_check').get()?.quick_check || 'failed'; const ready = dbCheck === 'ok'; return json(res, ready ? 200 : 503, { ok: ready, databaseCheck: dbCheck, uptimeSeconds: Math.floor(process.uptime()), app: 'StayTrip', version: '7.0.28', database: 'sqlite', capabilities: ['personal-data-export','account-deletion-cooling-off','account-anonymization-after-admin-review','privacy-retention-housekeeping','verification-data-access-transparency','owner-withdraw-pending-verification','verification-review-step-up-2fa','single-use-totp-step-counter','admin-verification-review-throttling','admin-audit-log','global-listing-schema','moderation','country-policy-gate','favorites','saved-searches','abuse-reports','advanced-price-filters','saved-search-ui','favorites-ui','promotion-orders','manual-payment-review','currency-aware-price-filter','promotion-history-ui','atomic-promotion-review','strict-price-range-validation','session-revocation','production-origin-enforcement','bounded-rate-limits','verified-sqlite-backup-tool','account-aware-login-throttling','uniform-login-failure-work','bounded-login-password-work','admin-totp-two-factor','encrypted-totp-secret-storage','one-time-admin-recovery-codes','authenticated-password-change','global-session-revocation-on-password-change','email-verification-tokens','single-use-password-reset-tokens','email-webhook-delivery','subject-aware-auth-throttling','token-guess-throttling','registration-abuse-controls','duplicate-listing-detection','suspicious-content-moderation-flags','duplicate-report-suppression','manual-identity-verification-workflow','manual-property-rights-verification-workflow','verification-review-audit-log','public-contact-detail-blocking','public-listing-search-throttling','public-listing-detail-throttling','public-recommendation-rate-limits','public-review-rate-limits','private-owner-buyer-messaging','conversation-participant-access-control','message-rate-limits','conversation-user-blocking','conversation-abuse-reporting','admin-conversation-moderation','in-app-notifications','unread-notification-counts','notification-read-receipts','mutual-completion-confirmation','two-way-reputation-reviews','review-reporting','admin-review-moderation','public-reputation-summary','production-startup-placeholder-rejection','mandatory-production-admin-totp','totp-enrollment-replay-prevention','single-use-recovery-code-totp','trusted-proxy-client-ip','production-sqlite-file-permissions','public-contact-detail-sanitization','public-review-contact-sanitization','email-webhook-redirect-rejection','26-language-locale-selector','localized-account-verification-and-privacy-ui-twenty-six-locales','localized-admin-security-and-review-static-ui-twenty-six-locales','complete-french-web-mobile-dictionary','complete-japanese-web-mobile-dictionary','complete-korean-web-mobile-dictionary','complete-simplified-chinese-web-mobile-dictionary','complete-spanish-web-mobile-dictionary','complete-portuguese-web-mobile-dictionary','browser-language-auto-detection','shared-web-ios-android-locale-registry','native-language-picker','native-language-preference-persistence','device-language-detection-ios-android','localized-listing-trust-badges-twenty-six-web-locales','localized-favorite-accessibility-label-twenty-six-web-locales','locale-aware-currency-and-privacy-date-formatting','localized-web-browser-dialogs-twenty-six-locales','shared-client-api-error-localization-twenty-six-locales','complete-italian-dutch-russian-turkish-indonesian-web-mobile-dictionaries','complete-polish-web-mobile-dictionary','complete-ukrainian-web-mobile-dictionary','localized-api-errors-polish-ukrainian-italian-dutch-russian-turkish-indonesian','consent-gated-translation-provider-adapter','translation-provider-status-endpoint','translation-rate-limiting','no-translation-of-private-content-without-explicit-consent','native-saved-listings-ui-ios-android','native-conversation-inbox-ui-ios-android','native-notification-center-ui-ios-android','native-owner-contact-flow-ios-android','native-identity-verification-request-ui-ios-android','native-personal-data-export-ui-ios-android','native-account-deletion-request-and-cancel-ui-ios-android','native-review-history-ui-ios-android','native-mutual-completion-and-review-submission-ui-ios-android','listing-image-upload-jpeg-png-webp-5mb-eight-per-listing','listing-image-owner-only-upload-and-private-file-write','listing-image-public-read-with-randomized-file-names','listing-coordinate-validation-and-openstreetmap-links','native-image-library-picker-and-upload-ios-android','interactive-openstreetmap-location-picker-web-ios-android','localized-map-and-media-controls-twenty-six-locales','native-map-webview-navigation-restriction','resumable-listing-image-upload-client-flow','transactional-listing-image-count-enforcement','expo-local-ui-preview-without-backend','nominatim-address-search-and-reverse-geocoding','gps-location-permission-flow','listing-image-delete-and-replace-owner-only','listing-image-exif-xmp-metadata-stripping','listing-image-decode-and-mime-verification','listing-image-exif-orientation-correction','listing-image-resize-to-2560','listing-image-webp-reencoding','listing-image-exif-iptc-xmp-stripping','listing-image-output-size-limit','persistent-volume-docker-deployment-template','translation-user-consent-ui-listing-and-chat','listing-original-and-translation-side-by-side','multi-term-property-search','weighted-property-search-relevance','booking-calendar-api','atomic-booking-overlap-protection','idempotent-booking-requests','past-check-in-date-rejection','expired-booking-hold-release','active-hold-availability-filter','atomic-owner-calendar-blocking','cancelled-hold-inventory-release','provider-neutral-payment-intents','signed-payment-webhooks','provider-neutral-identity-verification-sessions','signed-identity-webhooks','expo-push-device-registry','automatic-translation-preferences','consent-gated-automatic-translation-api','explainable-property-recommendations','partner-feed-import-review-gate'] }, headers); }
        if (req.method === 'GET' && pathname === '/api/my/preferences') {
          requireUser(user);
          const pref=db.prepare('SELECT preferred_language AS preferredLanguage,auto_translate AS autoTranslate,translation_external_consent AS translationExternalConsent FROM user_preferences WHERE user_id=?').get(user.id) || {preferredLanguage:'',autoTranslate:0,translationExternalConsent:0};
          return json(res,200,{preferences:{...pref,autoTranslate:Boolean(pref.autoTranslate),translationExternalConsent:Boolean(pref.translationExternalConsent)}},headers);
        }
        if (req.method === 'PUT' && pathname === '/api/my/preferences') {
          requireUser(user); const body=await parseBody(req); const language=cleanString(body.preferredLanguage,12).toLowerCase();
          if(language && !LANGUAGE_CODES.has(language)) return json(res,400,{error:'Ngôn ngữ không được hỗ trợ.'},headers);
          const auto=body.autoTranslate===true?1:0, consent=body.translationExternalConsent===true?1:0;
          if(auto && !consent) return json(res,400,{error:'Muốn tự dịch phải đồng ý xử lý nội dung bởi nhà cung cấp dịch bên ngoài.'},headers);
          if(auto && !(typeof translationProvider==='function'||translationProviderUrl)) return json(res,503,{error:'Chưa cấu hình nhà cung cấp dịch thuật; tùy chọn tự dịch chưa được lưu.',code:'TRANSLATION_NOT_CONFIGURED'},headers);
          db.prepare(`INSERT INTO user_preferences(user_id,preferred_language,auto_translate,translation_external_consent,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET preferred_language=excluded.preferred_language,auto_translate=excluded.auto_translate,translation_external_consent=excluded.translation_external_consent,updated_at=CURRENT_TIMESTAMP`).run(user.id,language,auto,consent);
          return json(res,200,{ok:true,automaticTranslationAvailable:Boolean(auto&&consent&&(translationProvider||translationProviderUrl)),providerConfigured:Boolean(translationProvider||translationProviderUrl)},headers);
        }
        if (req.method === 'GET' && pathname === '/api/recommendations') {
          // Recommendations may call a paid external AI provider; cap public requests before DB work/provider calls.
          if (!rateLimit(req, 'public-recommendations', 30, 60 * 1000)) return json(res,429,{error:'Bạn yêu cầu gợi ý quá nhanh. Vui lòng chờ một phút rồi thử lại.',code:'RECOMMENDATION_RATE_LIMIT'},headers);
          const query=cleanString(url.searchParams.get('q'),180).toLocaleLowerCase(); const tokens=[...new Set(query.match(/[\p{L}\p{N}]{2,}/gu)||[])].slice(0,12);
          const budget=Number(url.searchParams.get('maxPrice')||0); const currency=cleanString(url.searchParams.get('currency'),3).toUpperCase();
          const type=cleanString(url.searchParams.get('type'),30); const deal=cleanString(url.searchParams.get('deal'),30); const country=cleanString(url.searchParams.get('country'),2).toUpperCase();
          let rows=db.prepare(`SELECT * FROM listings WHERE status='approved' AND (is_demo=1 OR EXISTS(SELECT 1 FROM country_policies cp WHERE cp.country_code=listings.country_code AND cp.enabled=1 AND cp.expires_at>=?)) ORDER BY created_at DESC LIMIT 300`).all(new Date().toISOString().slice(0,10));
          const ranked=rows.map(row=>{const listing=safePublicListing(row);const text=[listing.title,listing.description,listing.city,listing.area,listing.countryName,listing.type,listing.deal].join(' ').toLocaleLowerCase();let score=0;for(const token of tokens)if(text.includes(token))score+=3; if(type&&listingMatchesCategory(listing.type,type))score+=8;if(deal&&listing.deal===deal)score+=8;if(country&&listing.countryCode===country)score+=5;if(budget>0&&currency===listing.currency&&listing.price<=budget)score+=6;if(listing.ownershipVerificationStatus==='verified')score+=3;if(listing.ownerIdentityStatus==='verified')score+=2;const reasons=[];if(type&&listingMatchesCategory(listing.type,type))reasons.push('Đúng danh mục tìm kiếm');if(deal&&listing.deal===deal)reasons.push('Đúng hình thức giao dịch');if(country&&listing.countryCode===country)reasons.push('Đúng quốc gia');if(budget>0&&currency===listing.currency&&listing.price<=budget)reasons.push('Trong ngân sách');if(tokens.some(t=>text.includes(t)))reasons.push('Khớp nội dung tìm kiếm');return {...listing,recommendationScore:score,recommendationReasons:reasons};}).filter(x=>x.recommendationScore>0||(!tokens.length&&!type&&!deal&&!country&&!budget)).sort((a,b)=>b.recommendationScore-a.recommendationScore||String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,30);
          if (aiMatchingProviderUrl && aiMatchingProviderSecret && ranked.length && query) {
            try {
              const ai = await callConfiguredProvider(aiMatchingProviderUrl, aiMatchingProviderSecret, {
                query, language: stateLanguageForMatching(user, db),
                candidates: ranked.slice(0, 50).map(x => ({ id: x.id, title: x.title, description: x.description, type: x.type, deal: x.deal, price: x.price, currency: x.currency, country: x.countryName, city: x.city, bedrooms: x.bedrooms, areaSqm: x.areaSqm, trust: { ownerIdentityStatus: x.ownerIdentityStatus, ownershipVerificationStatus: x.ownershipVerificationStatus } }))
              });
              const allowed = new Map(ranked.map(x => [x.id, x])); const seen = new Set(); const ordered = [];
              for (const rawId of (Array.isArray(ai.rankedIds) ? ai.rankedIds : [])) {
                const id = Number(rawId);
                if (!Number.isSafeInteger(id) || seen.has(id) || !allowed.has(id)) continue;
                seen.add(id); ordered.push(allowed.get(id));
              }
              if (ordered.length) return json(res, 200, {
                recommendations: ordered.map(x => {
                  const rawScore = ai.scores?.[x.id];
                  const score = typeof rawScore === 'number' && Number.isFinite(rawScore) ? Math.max(-1000, Math.min(1000, rawScore)) : x.recommendationScore;
                  const reasons = Array.isArray(ai.reasons?.[x.id]) ? ai.reasons[x.id].filter(v => typeof v === 'string' && v.trim()).slice(0, 5).map(v => cleanString(v, 180)) : x.recommendationReasons;
                  return { ...x, recommendationScore: score, recommendationReasons: reasons };
                }), method: 'configured-ai-ranking', semanticModel: true,
                note: 'AI provider đã xếp hạng; ID ngoài tập ứng viên, ID trùng và điểm không hợp lệ đã bị loại.'
              }, headers);
            } catch { /* deterministic fallback */ }
          }
          return json(res,200,{recommendations:ranked,method:'explainable-hybrid-ranking-v1',semanticModel:false,note:'Đang dùng xếp hạng có giải thích theo từ khóa và thuộc tính; cấu hình AI_MATCHING_PROVIDER_URL/SECRET để bật xếp hạng ngữ nghĩa từ nhà cung cấp AI.'},headers);
        }
        if (req.method === 'GET' && pathname === '/api/integrations/status') {
          return json(res,200,{translation:{configured:Boolean(translationProvider||translationProviderUrl)},payments:{configured:Boolean(paymentProviderUrl&&paymentProviderSecret),webhookConfigured:Boolean(paymentWebhookSecret)},identity:{configured:Boolean(identityProviderUrl&&identityProviderSecret)},push:{configured:expoPushEnabled},internationalFeeds:{ingestSecretConfigured:Boolean(feedImportSecret)},aiMatching:{configured:Boolean(aiMatchingProviderUrl&&aiMatchingProviderSecret)},automaticTranslationRequiresUserConsent:true,externalServicesEnabledOnlyWhenConfigured:true},headers);
        }
        if (req.method === 'POST' && pathname === '/api/my/push-devices') {
          requireUser(user); const body=await parseBody(req); const token=cleanString(body.expoPushToken,200); const platform=cleanString(body.platform,10);
          if(!/^ExponentPushToken\[[A-Za-z0-9_-]+\]$/.test(token)||!['ios','android'].includes(platform))return json(res,400,{error:'Expo push token hoặc nền tảng không hợp lệ.'},headers);
          db.prepare(`INSERT INTO push_devices(user_id,expo_push_token,platform,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(expo_push_token) DO UPDATE SET user_id=excluded.user_id,platform=excluded.platform,updated_at=CURRENT_TIMESTAMP`).run(user.id,token,platform);
          return json(res,201,{ok:true,registered:true,pushDeliveryEnabled:expoPushEnabled},headers);
        }
        if (req.method === 'DELETE' && pathname === '/api/my/push-devices') {
          requireUser(user); const body=await parseBody(req); const token=cleanString(body.expoPushToken,200); db.prepare('DELETE FROM push_devices WHERE user_id=? AND expo_push_token=?').run(user.id,token); return json(res,200,{ok:true},headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/bookings') {
          requireUser(user); expirePendingBookings(); const rows=db.prepare(`SELECT b.id,b.listing_id AS listingId,l.title AS listingTitle,b.start_date AS startDate,b.end_date AS endDate,b.guest_count AS guestCount,b.total_amount AS totalAmount,b.currency,b.status,b.created_at AS createdAt FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE b.guest_id=? OR b.owner_id=? ORDER BY b.id DESC LIMIT 100`).all(user.id,user.id); return json(res,200,{bookings:rows},headers);
        }
        if (req.method === 'POST' && pathname === '/api/my/bookings') {
          requireUser(user); if(!rateLimit(req,`booking-create:${user.id}`,10,60*60*1000))return json(res,429,{error:'Bạn tạo yêu cầu đặt chỗ quá nhanh.'},headers);
          const body=await parseBody(req); const listingId=Number(body.listingId); const start=cleanString(body.startDate,10), end=cleanString(body.endDate,10); const guests=Number(body.guestCount||1); const idem=cleanString(body.idempotencyKey,80);
          if(!Number.isSafeInteger(listingId)||listingId<1||!validISODate(start)||!validISODate(end)||start>=end||!Number.isInteger(guests)||guests<1||guests>30||!/^[A-Za-z0-9_-]{12,80}$/.test(idem))return json(res,400,{error:'Ngày, số khách, mã chống tạo đơn lặp hoặc tin đăng không hợp lệ.'},headers);
          if(start<bookingNowSql().slice(0,10))return json(res,400,{error:'Ngày nhận phòng không được nằm trong quá khứ.'},headers);
          const listing=db.prepare("SELECT * FROM listings WHERE id=? AND status='approved' AND is_demo=0").get(listingId); if(!listing)return json(res,404,{error:'Chỉ có thể đặt tin thật đã được duyệt.'},headers); if(listing.user_id===user.id)return json(res,400,{error:'Bạn không thể tự đặt tin của mình.'},headers); if(!['short_rent','weekly','monthly'].includes(listing.deal))return json(res,400,{error:'Tin đăng này không hỗ trợ đặt chỗ trực tuyến.'},headers);
          const days=Math.round((Date.parse(`${end}T00:00:00Z`)-Date.parse(`${start}T00:00:00Z`))/86400000); if(days<1||days>365)return json(res,400,{error:'Thời gian đặt chỗ phải từ 1 đến 365 ngày.'},headers);
          const unit=listing.deal==='weekly'?Math.ceil(days/7):listing.deal==='monthly'?Math.ceil(days/30):days; const total=Number((listing.price*unit).toFixed(2));
          const nowSql=bookingNowSql();
          db.exec('BEGIN IMMEDIATE'); try { db.prepare("UPDATE bookings SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE status='pending_payment' AND hold_expires_at<>'' AND hold_expires_at<=?").run(nowSql); const duplicate=db.prepare('SELECT id,status FROM bookings WHERE guest_id=? AND idempotency_key=?').get(user.id,idem); if(duplicate){db.exec('COMMIT');return json(res,200,{ok:true,bookingId:duplicate.id,status:duplicate.status,idempotentReplay:true},headers);} const overlap=db.prepare(`SELECT 1 FROM bookings WHERE listing_id=? AND (status='confirmed' OR (status='pending_payment' AND hold_expires_at>?)) AND start_date<? AND end_date>? LIMIT 1`).get(listingId,nowSql,end,start); const block=db.prepare(`SELECT 1 FROM availability_blocks WHERE listing_id=? AND block_type='unavailable' AND start_date<? AND end_date>? LIMIT 1`).get(listingId,end,start); if(overlap||block){db.exec('ROLLBACK');return json(res,409,{error:'Khoảng ngày này không còn trống.'},headers);} const result=db.prepare(`INSERT INTO bookings(listing_id,guest_id,owner_id,start_date,end_date,guest_count,total_amount,currency,hold_expires_at,idempotency_key) VALUES(?,?,?,?,?,?,?,?,datetime(?,'+30 minutes'),?)`).run(listingId,user.id,listing.user_id,start,end,guests,total,listing.currency,nowSql,idem); db.exec('COMMIT'); void sendExpoPush(listing.user_id,'Có yêu cầu đặt chỗ mới',`Tin #${listingId}: ${start} đến ${end}.`,{listingId}); return json(res,201,{ok:true,bookingId:Number(result.lastInsertRowid),status:'pending_payment',holdMinutes:30,totalAmount:total,currency:listing.currency,message:'Đã giữ yêu cầu đặt chỗ trong 30 phút ở trạng thái chờ thanh toán; chưa xác nhận đặt phòng.'},headers); } catch(error){try{db.exec('ROLLBACK')}catch{} throw error;}
        }
        const availabilityMatch=pathname.match(/^\/api\/listings\/(\d+)\/availability$/);
        if(availabilityMatch&&req.method==='GET') { expirePendingBookings(); const id=Number(availabilityMatch[1]); const start=cleanString(url.searchParams.get('start'),10),end=cleanString(url.searchParams.get('end'),10); if(!validISODate(start)||!validISODate(end)||start>=end)return json(res,400,{error:'Khoảng ngày không hợp lệ.'},headers); const blocks=db.prepare(`SELECT start_date AS startDate,end_date AS endDate,block_type AS type FROM availability_blocks WHERE listing_id=? AND start_date<? AND end_date>? ORDER BY start_date`).all(id,end,start); const booked=db.prepare(`SELECT start_date AS startDate,end_date AS endDate,'booked' AS type FROM bookings WHERE listing_id=? AND (status='confirmed' OR (status='pending_payment' AND hold_expires_at>?)) AND start_date<? AND end_date>?`).all(id,bookingNowSql(),end,start); return json(res,200,{blocks:[...blocks,...booked]},headers); }
        if(availabilityMatch&&req.method==='POST'){requireUser(user);const id=Number(availabilityMatch[1]);const listing=db.prepare('SELECT id FROM listings WHERE id=? AND user_id=? AND is_demo=0').get(id,user.id);if(!listing)return json(res,404,{error:'Không tìm thấy tin thuộc tài khoản của bạn.'},headers);const body=await parseBody(req);const start=cleanString(body.startDate,10),end=cleanString(body.endDate,10),type=body.type==='available'?'available':'unavailable';if(!validISODate(start)||!validISODate(end)||start>=end)return json(res,400,{error:'Khoảng ngày không hợp lệ.'},headers);const nowSql=bookingNowSql();db.exec('BEGIN IMMEDIATE');try{db.prepare("UPDATE bookings SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE status='pending_payment' AND hold_expires_at<>'' AND hold_expires_at<=?").run(nowSql);if(type==='unavailable'){const occupied=db.prepare("SELECT 1 FROM bookings WHERE listing_id=? AND (status='confirmed' OR (status='pending_payment' AND hold_expires_at>?)) AND start_date<? AND end_date>? LIMIT 1").get(id,nowSql,end,start);if(occupied){db.exec('ROLLBACK');return json(res,409,{error:'Không thể khóa lịch vì khoảng ngày đang có yêu cầu giữ chỗ hoặc đặt phòng đã xác nhận.'},headers);}}const result=db.prepare('INSERT INTO availability_blocks(listing_id,owner_id,start_date,end_date,block_type,note) VALUES(?,?,?,?,?,?)').run(id,user.id,start,end,type,cleanString(body.note,200));db.exec('COMMIT');return json(res,201,{ok:true,id:Number(result.lastInsertRowid)},headers);}catch(error){try{db.exec('ROLLBACK')}catch{}throw error;}}
        const bookingCancelMatch=pathname.match(/^\/api\/my\/bookings\/(\d+)\/cancel$/);
        if(bookingCancelMatch&&req.method==='POST'){requireUser(user);expirePendingBookings();const changed=db.prepare("UPDATE bookings SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND (guest_id=? OR owner_id=?) AND status='pending_payment' AND hold_expires_at>?").run(Number(bookingCancelMatch[1]),user.id,user.id,bookingNowSql());if(!changed.changes)return json(res,409,{error:'Không tìm thấy đặt chỗ đang chờ còn hiệu lực hoặc đặt chỗ đã được xác nhận.'},headers);return json(res,200,{ok:true,status:'cancelled'},headers);}
        if (req.method === 'POST' && pathname === '/api/my/payment-intents') {
          requireUser(user); expirePendingBookings();
          const body = await parseBody(req); const bookingId = Number(body.bookingId);
          const booking = db.prepare("SELECT * FROM bookings WHERE id=? AND guest_id=? AND status='pending_payment' AND hold_expires_at>?").get(bookingId, user.id, bookingNowSql());
          if (!booking) return json(res, 404, { error: 'Không tìm thấy yêu cầu đặt chỗ đang chờ thanh toán.' }, headers);
          if (!paymentProviderUrl || !paymentProviderSecret) return json(res, 503, { error: 'Chưa cấu hình cổng thanh toán. Không có khoản tiền nào bị thu.', code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' }, headers);
          let intent;
          db.exec('BEGIN IMMEDIATE');
          try {
            const existing = db.prepare("SELECT id,provider_reference,checkout_url,status FROM payment_intents WHERE booking_id=? AND status IN ('created','pending') ORDER BY id DESC LIMIT 1").get(booking.id);
            if (existing?.checkout_url) { db.exec('COMMIT'); return json(res, 200, { ok: true, paymentIntentId: existing.id, checkoutUrl: existing.checkout_url, status: existing.status, idempotentReplay: true }, headers); }
            if (existing) { db.exec('COMMIT'); return json(res, 409, { error: 'Yêu cầu thanh toán đang được khởi tạo. Vui lòng thử lại sau.', code: 'PAYMENT_INTENT_PROCESSING' }, headers); }
            const localReference = `gh_booking_${booking.id}_${randomBytes(12).toString('hex')}`;
            const result = db.prepare("INSERT INTO payment_intents(booking_id,user_id,provider,provider_reference,checkout_url,amount,currency,status) VALUES(?,?, 'configured',?,'',?,?, 'created')").run(booking.id, user.id, localReference, booking.total_amount, booking.currency);
            intent = { id: Number(result.lastInsertRowid), provider_reference: localReference };
            db.exec('COMMIT');
          } catch (error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
          try {
            const provider = await callConfiguredProvider(paymentProviderUrl, paymentProviderSecret, {
              reference: intent.provider_reference, idempotencyKey: `booking_${booking.id}`, amount: booking.total_amount,
              currency: booking.currency, description: `GLOBAL HOME booking #${booking.id}`,
              returnUrl: `${publicOrigin || 'http://localhost'}/?booking=${booking.id}`
            });
            const checkoutUrl = cleanString(provider.checkoutUrl, 2000);
            if (!/^https:\/\//i.test(checkoutUrl)) throw new Error('Provider không trả checkout URL HTTPS.');
            const providerReference = cleanString(provider.reference || intent.provider_reference, 180);
            db.prepare("UPDATE payment_intents SET provider=?,provider_reference=?,checkout_url=?,status='pending',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='created'").run(cleanString(provider.provider || 'configured', 40), providerReference, checkoutUrl, intent.id);
            return json(res, 201, { ok: true, paymentIntentId: intent.id, checkoutUrl, status: 'pending' }, headers);
          } catch (error) {
            db.prepare("UPDATE payment_intents SET status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='created'").run(intent.id);
            return json(res, error.status || 502, { error: 'Không thể khởi tạo thanh toán. Chưa xác nhận hoặc thu tiền.', code: error.code || 'PAYMENT_PROVIDER_FAILED' }, headers);
          }
        }
        if (req.method === 'POST' && pathname === '/api/webhooks/payments') {
          if (!paymentWebhookSecret) return json(res, 503, { error: 'Webhook thanh toán chưa được cấu hình.' }, headers);
          const body = await parseBody(req);
          const signature = cleanString(req.headers['x-gh-signature'], 128);
          const expected = createHmac('sha256', paymentWebhookSecret).update(JSON.stringify(body)).digest('hex');
          if (!safeEqual(signature, expected)) return json(res, 401, { error: 'Chữ ký webhook không hợp lệ.' }, headers);

          const eventId = cleanString(body.eventId, 160);
          const reference = cleanString(body.reference, 180);
          const status = cleanString(body.status, 20).toLowerCase();
          const amount = Number(body.amount);
          const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : '';
          if (!eventId || !reference || !['paid', 'failed', 'refunded'].includes(status)) {
            return json(res, 400, { error: 'Sự kiện thanh toán không hợp lệ.' }, headers);
          }
          // Amount and currency are mandatory. A signed event without both is not sufficient proof of payment.
          if (body.amount === undefined || body.amount === null || body.amount === '' || !Number.isFinite(amount) || amount <= 0 || !/^[A-Z]{3}$/.test(currency)) {
            return json(res, 400, { error: 'Webhook bắt buộc phải có số tiền hợp lệ và mã tiền tệ ISO 4217.' }, headers);
          }

          try {
            db.exec('BEGIN IMMEDIATE');
            db.prepare('INSERT INTO payment_webhook_events(event_id) VALUES(?)').run(eventId);
            const intent = db.prepare('SELECT * FROM payment_intents WHERE provider_reference=?').get(reference);
            if (!intent) {
              db.exec('ROLLBACK');
              return json(res, 404, { error: 'Không tìm thấy giao dịch.' }, headers);
            }
            if (amount !== Number(intent.amount) || currency !== String(intent.currency).toUpperCase()) {
              db.exec('ROLLBACK');
              return json(res, 400, { error: 'Số tiền hoặc đơn vị tiền webhook không khớp giao dịch.' }, headers);
            }

            const booking = db.prepare('SELECT id, status, hold_expires_at FROM bookings WHERE id=?').get(intent.booking_id);
            if (!booking) {
              db.exec('ROLLBACK');
              return json(res, 409, { error: 'Giao dịch không còn liên kết với đơn đặt chỗ hợp lệ.' }, headers);
            }
            const currentPaymentStatus = String(intent.status || '').toLowerCase();
            if (currentPaymentStatus === 'paid' && status !== 'refunded') {
              db.exec('ROLLBACK');
              return json(res, 409, { error: 'Giao dịch đã thanh toán; không thể ghi đè bằng sự kiện khác.' }, headers);
            }
            if (currentPaymentStatus === 'refunded') {
              db.exec('ROLLBACK');
              return json(res, 409, { error: 'Giao dịch đã được hoàn tiền; không thể thay đổi trạng thái.' }, headers);
            }
            if (currentPaymentStatus === 'failed' && status !== 'failed') {
              db.exec('ROLLBACK');
              return json(res, 409, { error: 'Giao dịch đã thất bại; không thể chuyển thành đã thanh toán.' }, headers);
            }
            if (status === 'refunded' && currentPaymentStatus !== 'paid') {
              db.exec('ROLLBACK');
              return json(res, 409, { error: 'Chỉ có thể xác nhận hoàn tiền cho giao dịch đã thanh toán.' }, headers);
            }

            let refundRequired = false;
            let bookingAction = 'unchanged';
            if (status === 'paid') {
              const nowSql = new Date(clockNow()).toISOString().replace('T', ' ').slice(0, 19);
              const holdStillValid = booking.status === 'pending_payment' && booking.hold_expires_at > nowSql;
              if (holdStillValid) {
                db.prepare("UPDATE bookings SET status='confirmed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending_payment'").run(booking.id);
                bookingAction = 'confirmed';
              } else {
                // Never revive a cancelled/expired booking or confirm a payment after its hold expired.
                if (booking.status === 'pending_payment') {
                  db.prepare("UPDATE bookings SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending_payment'").run(booking.id);
                }
                refundRequired = true;
                bookingAction = 'refund_required';
              }
            } else if (status === 'failed') {
              if (booking.status === 'pending_payment') {
                db.prepare("UPDATE bookings SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending_payment'").run(booking.id);
                bookingAction = 'cancelled';
              }
            } else if (status === 'refunded') {
              if (booking.status === 'confirmed') {
                db.prepare("UPDATE bookings SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='confirmed'").run(booking.id);
                bookingAction = 'cancelled_after_refund';
              }
            }
            db.prepare('UPDATE payment_intents SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(status, intent.id);
            db.exec('COMMIT');
            return json(res, 200, {
              ok: true,
              processed: true,
              bookingAction,
              ...(refundRequired ? { refundRequired: true, note: 'Khoản thanh toán đến sau khi đơn đã hết hạn/bị hủy; cần hoàn tiền qua cổng thanh toán. Đơn không được xác nhận.' } : {})
            }, headers);
          } catch (error) {
            try { db.exec('ROLLBACK'); } catch {}
            if (String(error.message).includes('UNIQUE')) return json(res, 200, { ok: true, duplicate: true }, headers);
            throw error;
          }
        }
        if(req.method==='POST'&&pathname==='/api/my/verifications/provider-session'){
          requireUser(user);if(!identityProviderUrl||!identityProviderSecret)return json(res,503,{error:'Chưa cấu hình nhà cung cấp eKYC. Yêu cầu hiện tại không được gửi đi.',code:'IDENTITY_PROVIDER_NOT_CONFIGURED'},headers);const body=await parseBody(req);const requestId=Number(body.verificationRequestId);const request=db.prepare("SELECT * FROM verification_requests WHERE id=? AND user_id=? AND status='pending' AND withdrawn_at='' ").get(requestId,user.id);if(!request)return json(res,404,{error:'Không tìm thấy yêu cầu xác minh đang chờ.'},headers);const prior=db.prepare("SELECT id,redirect_url,status FROM provider_verification_sessions WHERE verification_request_id=? AND status IN ('created','pending') ORDER BY id DESC LIMIT 1").get(request.id);if(prior?.redirect_url)return json(res,200,{ok:true,sessionId:prior.id,redirectUrl:prior.redirect_url,status:prior.status,idempotentReplay:true},headers);try{const provider=await callConfiguredProvider(identityProviderUrl,identityProviderSecret,{reference:`verification_${request.id}`,type:request.verification_type,documentType:request.document_type,callbackUrl:`${publicOrigin}/api/webhooks/identity`});const redirectUrl=cleanString(provider.redirectUrl,2000);if(!/^https:\/\//i.test(redirectUrl))throw new Error('Invalid provider redirect');const result=db.prepare('INSERT INTO provider_verification_sessions(verification_request_id,user_id,provider,provider_reference,redirect_url,status) VALUES(?,?,?,?,?,?)').run(request.id,user.id,cleanString(provider.provider||'configured',40),cleanString(provider.reference||`verification_${request.id}`,180),redirectUrl,'pending');return json(res,201,{ok:true,sessionId:Number(result.lastInsertRowid),redirectUrl,status:'pending'},headers);}catch{return json(res,502,{error:'Không tạo được phiên xác minh. Trạng thái hồ sơ chưa thay đổi.'},headers);}}
        if(req.method==='POST'&&pathname==='/api/webhooks/identity'){
          if(!identityProviderSecret)return json(res,503,{error:'Webhook eKYC chưa được cấu hình.'},headers);
          const body=await parseBody(req);
          const signature=cleanString(req.headers['x-gh-signature'],128);
          const expected=createHmac('sha256',identityProviderSecret).update(JSON.stringify(body)).digest('hex');
          if(!safeEqual(signature,expected))return json(res,401,{error:'Chữ ký webhook eKYC không hợp lệ.'},headers);
          const eventId=cleanString(body.eventId,160),reference=cleanString(body.reference,180),status=cleanString(body.status,20);
          if(!eventId||!reference||!['verified','rejected','pending'].includes(status))return json(res,400,{error:'Sự kiện xác minh không hợp lệ.'},headers);
          try{
            db.exec('BEGIN IMMEDIATE');
            db.prepare('INSERT INTO payment_webhook_events(event_id) VALUES(?)').run(`identity:${eventId}`);
            const session=db.prepare(`SELECT s.*,v.verification_type,v.listing_id,l.country_code AS listing_country_code FROM provider_verification_sessions s JOIN verification_requests v ON v.id=s.verification_request_id LEFT JOIN listings l ON l.id=v.listing_id WHERE s.provider_reference=? AND v.status='pending' AND v.withdrawn_at=''`).get(reference);
            if(!session){db.exec('ROLLBACK');return json(res,404,{error:'Không tìm thấy phiên xác minh.'},headers);}
            if(body.verificationType!==session.verification_type){db.exec('ROLLBACK');return json(res,400,{error:'Loại xác minh trong webhook không khớp hồ sơ.'},headers);}
            const evidenceReference=cleanString(body.evidenceReference,200);
            const evidenceCountry=cleanString(body.countryCode,2).toUpperCase();
            if(status==='verified'&&!/^[A-Za-z0-9._:-]{6,200}$/.test(evidenceReference)){db.exec('ROLLBACK');return json(res,400,{error:'Kết quả verified phải kèm mã bằng chứng do nhà cung cấp cấp.'},headers);}
            if(status==='verified'&&['ownership','agent_authorization'].includes(session.verification_type)&&(!/^[A-Z]{2}$/.test(evidenceCountry)||evidenceCountry!==String(session.listing_country_code||'').toUpperCase())){db.exec('ROLLBACK');return json(res,400,{error:'Xác minh quyền sở hữu/đại diện phải xác nhận đúng quốc gia của bất động sản.'},headers);}
            db.prepare('UPDATE provider_verification_sessions SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(status,session.id);
            if(status==='verified'||status==='rejected'){
              const finalStatus=status==='verified'?'approved':'rejected';
              const auditNote=status==='verified'?`Provider=${session.provider}; type=${session.verification_type}; evidence=${evidenceReference}; country=${evidenceCountry||'not_applicable'}`:`Provider=${session.provider}; type=${session.verification_type}; rejected`;
              const changed=db.prepare(`UPDATE verification_requests SET status=?,reviewed_at=CURRENT_TIMESTAMP,admin_note=? WHERE id=? AND status='pending' AND withdrawn_at=''`).run(finalStatus,auditNote,session.verification_request_id);
              if(changed.changes){
                if(session.verification_type==='identity')db.prepare('UPDATE users SET identity_verification_status=? WHERE id=?').run(status,session.user_id);
                if(session.verification_type==='ownership')db.prepare('UPDATE listings SET ownership_verification_status=? WHERE id=?').run(status,session.listing_id);
                if(session.verification_type==='agent_authorization')db.prepare('UPDATE listings SET agent_authorization_status=? WHERE id=?').run(status,session.listing_id);
              }
            }
            db.exec('COMMIT');
            return json(res,200,{ok:true,processed:true},headers);
          }catch(error){try{db.exec('ROLLBACK')}catch{}if(String(error.message).includes('UNIQUE'))return json(res,200,{ok:true,duplicate:true},headers);throw error;}
        }
        if(req.method==='POST'&&pathname==='/api/integrations/feeds/import'){
          requireAdmin(user);if(!feedImportSecret)return json(res,503,{error:'Chưa cấu hình khóa nhập dữ liệu đối tác.'},headers);const body=await parseBody(req);const signature=cleanString(req.headers['x-gh-signature'],128);const expected=createHmac('sha256',feedImportSecret).update(JSON.stringify(body)).digest('hex');if(!safeEqual(signature,expected))return json(res,401,{error:'Chữ ký nhập dữ liệu đối tác không hợp lệ.'},headers);const rows=Array.isArray(body.items)?body.items:[];if(rows.length<1||rows.length>100)return json(res,400,{error:'Mỗi lần nhập từ 1 đến 100 tin.'},headers);let imported=0,skipped=0;for(const item of rows){const source=cleanString(item.sourceCode,40),externalId=cleanString(item.externalId,120),title=cleanString(item.title,160),description=cleanString(item.description,3000),country=cleanString(item.countryCode,2).toUpperCase(),city=cleanString(item.city,100),type=cleanString(item.type,30),deal=cleanString(item.deal,30),price=Number(item.price),currency=cleanString(item.currency,3).toUpperCase(),sourceUrl=cleanString(item.sourceUrl,500);let sourceUrlValid=true;if(sourceUrl){try{const parsedSourceUrl=new URL(sourceUrl);sourceUrlValid=parsedSourceUrl.protocol==='https:'&&!parsedSourceUrl.username&&!parsedSourceUrl.password;}catch{sourceUrlValid=false;}}if(!source||(feedAllowedSources.size&&!feedAllowedSources.has(source.toLowerCase()))||!sourceUrlValid||!externalId||title.length<5||description.length<20||! /^[A-Z]{2}$/.test(country)||city.length<2||!LISTING_TYPES.has(type)||!DEAL_TYPES.has(deal)||!Number.isFinite(price)||price<=0||! /^[A-Z]{3}$/.test(currency)){skipped++;continue;}const exists=db.prepare('SELECT id FROM external_feed_items WHERE source_code=? AND external_id=?').get(source,externalId);if(exists){db.prepare('UPDATE external_feed_items SET source_url=?,last_seen_at=CURRENT_TIMESTAMP WHERE id=?').run(sourceUrl,exists.id);skipped++;continue;}db.exec('BEGIN IMMEDIATE');try{const result=db.prepare(`INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,area,bedrooms,area_sqm,original_language,status,is_demo) VALUES(NULL,?,?,?,?,?,?,?,?,?,?,?,?,'en','pending',0)`).run(title,description,type,deal,price,currency,country,cleanString(item.countryName,100),city,cleanString(item.area,100),Math.max(0,Math.min(30,Number(item.bedrooms)||0)),Math.max(0,Number(item.areaSqm)||0));db.prepare('INSERT INTO external_feed_items(source_code,external_id,listing_id,source_url) VALUES(?,?,?,?)').run(source,externalId,Number(result.lastInsertRowid),sourceUrl);db.exec('COMMIT');imported++;}catch(error){try{db.exec('ROLLBACK')}catch{}throw error;}}recordAdminAction(user,'external_feed_import','feed',null,`imported=${imported}; skipped=${skipped}`);return json(res,200,{ok:true,imported,skipped,note:'Tin đối tác được đưa vào trạng thái pending, không tự động công khai trước kiểm duyệt và xác minh quyền sử dụng dữ liệu.'},headers);}

        if (req.method === 'GET' && pathname === '/api/translation/status') {
          return json(res,200,{
            enabled: typeof translationProvider === 'function' || Boolean(translationProviderUrl),
            provider: typeof translationProvider === 'function' ? 'custom' : (translationProviderUrl ? 'LibreTranslate-compatible' : null),
            requiresUserConsent: true,
            languages: LANGUAGE_OPTIONS.map(({code})=>code),
            selectableLanguageCount: LANGUAGE_OPTIONS.length,
            fullyLocalizedUiLanguageCount: LANGUAGE_OPTIONS.filter(({code})=>hasFullWebTranslation(code) && hasFullMobileTranslation(code)).length,
            englishFallbackUiLanguageCount: LANGUAGE_OPTIONS.filter(({code})=>!hasFullWebTranslation(code) || !hasFullMobileTranslation(code)).length,
            fullyLocalizedLanguages: LANGUAGE_OPTIONS.filter(({code})=>hasFullWebTranslation(code) && hasFullMobileTranslation(code)).map(({code})=>code),
            englishFallbackLanguages: LANGUAGE_OPTIONS.filter(({code})=>!hasFullWebTranslation(code) || !hasFullMobileTranslation(code)).map(({code})=>code),
            additionalLanguagesUseEnglishUiFallback: LANGUAGE_OPTIONS.some(({code})=>!hasFullWebTranslation(code) || !hasFullMobileTranslation(code)),
            automaticDisplay: Boolean(user && (typeof translationProvider === 'function' || translationProviderUrl) && db.prepare('SELECT auto_translate,translation_external_consent FROM user_preferences WHERE user_id=?').get(user.id)?.auto_translate && db.prepare('SELECT translation_external_consent FROM user_preferences WHERE user_id=?').get(user.id)?.translation_external_consent),
            userInitiatedUi: true,
            note: 'Tự dịch chỉ bật khi người dùng đăng nhập, chọn ngôn ngữ đích, bật tự dịch và đồng ý gửi nội dung cho nhà cung cấp. Chưa cấu hình provider thì không tự gửi dữ liệu. Danh sách ngôn ngữ và số ngôn ngữ có giao diện đầy đủ được tính trực tiếp từ từ điển Web và Mobile; các ngôn ngữ chưa đủ bản dịch (nếu có) được liệt kê riêng trong englishFallbackLanguages. Khả năng dịch nội dung của provider tùy danh sách ngôn ngữ provider thực sự hỗ trợ.'
          },headers);
        }
        if (req.method === 'POST' && pathname === '/api/translate/automatic') {
          requireUser(user); if(!rateLimit(req,`translation-auto:${user.id}`,30,60*1000))return json(res,429,{error:'Bạn yêu cầu dịch quá nhanh.',code:'TRANSLATION_RATE_LIMIT'},headers);
          const pref=db.prepare('SELECT preferred_language,auto_translate,translation_external_consent FROM user_preferences WHERE user_id=?').get(user.id);
          if(!pref?.auto_translate||!pref.translation_external_consent)return json(res,403,{error:'Bạn chưa bật tự dịch và đồng ý xử lý nội dung bên ngoài.',code:'AUTO_TRANSLATION_NOT_ENABLED'},headers);
          if(typeof translationProvider!=='function'&&!translationProviderUrl)return json(res,503,{error:'Chưa cấu hình nhà cung cấp dịch thuật.',code:'TRANSLATION_NOT_CONFIGURED'},headers);
          const body=await parseBody(req);const textValue=typeof body.text==='string'?body.text.trim():'';const sourceLanguage=cleanString(body.sourceLanguage||'auto',12).toLowerCase();const targetLanguage=pref.preferred_language||cleanString(body.targetLanguage,12).toLowerCase();
          if(!textValue||textValue.length>5000||!['auto',...LANGUAGE_CODES].includes(sourceLanguage)||!LANGUAGE_CODES.has(targetLanguage))return json(res,400,{error:'Văn bản hoặc ngôn ngữ không hợp lệ.'},headers);
          if(sourceLanguage===targetLanguage)return json(res,200,{translatedText:textValue,sourceLanguage,targetLanguage,unchanged:true},headers);
          const cacheContext=body.context==='listing'?'listing':'private';const cacheKey=createHash('sha256').update(`${sourceLanguage}\0${targetLanguage}\0${textValue}`).digest('hex');if(cacheContext==='listing'){const cached=db.prepare('SELECT translated_text FROM translation_cache WHERE cache_key=?').get(cacheKey);if(cached)return json(res,200,{translatedText:cached.translated_text,sourceLanguage,targetLanguage,automatic:true,cached:true},headers);}
          try{let result;if(typeof translationProvider==='function')result=await translationProvider({text:textValue,sourceLanguage,targetLanguage,userId:user.id});else{const base=new URL(translationProviderUrl);if(base.protocol!=='https:'&&!(runtimeEnv!=='production'&&['localhost','127.0.0.1','::1'].includes(base.hostname)&&base.protocol==='http:'))throw new Error('HTTPS required');if(!base.pathname.endsWith('/'))base.pathname+='/';const response=await fetch(new URL('translate',base),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({q:textValue,source:sourceLanguage,target:targetLanguage,format:'text',...(translationApiKey?{api_key:translationApiKey}:{})}),redirect:'error',signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error('Translation provider failed');const payload=await response.json();result={translatedText:payload.translatedText,detectedLanguage:payload.detectedLanguage?.language||sourceLanguage};}const translatedText=typeof result==='string'?result:result?.translatedText;if(typeof translatedText!=='string'||!translatedText.trim()||translatedText.length>20000)throw new Error('Invalid translation result');if(cacheContext==='listing')db.prepare('INSERT INTO translation_cache(cache_key,translated_text,source_language,target_language) VALUES(?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET translated_text=excluded.translated_text,created_at=CURRENT_TIMESTAMP').run(cacheKey,translatedText,sourceLanguage,targetLanguage);return json(res,200,{translatedText,sourceLanguage:result?.detectedLanguage||sourceLanguage,targetLanguage,automatic:true,cached:false},headers);}catch{return json(res,502,{error:'Dịch tự động tạm thời không khả dụng; nội dung gốc được giữ nguyên.',code:'TRANSLATION_PROVIDER_FAILED'},headers);}
        }
        if (req.method === 'POST' && pathname === '/api/translate') {
          requireUser(user);
          if (!rateLimit(req,`translation:${user.id}`,20,60*1000)) return json(res,429,{error:'Bạn yêu cầu dịch quá nhanh. Vui lòng chờ một phút rồi thử lại.',code:'TRANSLATION_RATE_LIMIT'},headers);
          const body=await parseBody(req);
          const text=typeof body.text==='string'?body.text.trim():'';
          const sourceLanguage=cleanString(body.sourceLanguage||'auto',12).toLowerCase();
          const targetLanguage=cleanString(body.targetLanguage,12).toLowerCase();
          if (!text || text.length>5000 || !['auto',...LANGUAGE_CODES].includes(sourceLanguage) || !LANGUAGE_CODES.has(targetLanguage)) return json(res,400,{error:'Văn bản hoặc mã ngôn ngữ không hợp lệ. Văn bản tối đa 5.000 ký tự.',code:'INVALID_TRANSLATION_REQUEST'},headers);
          if (sourceLanguage===targetLanguage) return json(res,200,{translatedText:text,sourceLanguage,targetLanguage,unchanged:true},headers);
          if (body.consentToExternalProcessing!==true) return json(res,400,{error:'Bạn cần đồng ý gửi nội dung tới nhà cung cấp dịch thuật bên ngoài trước khi dịch.',code:'TRANSLATION_CONSENT_REQUIRED'},headers);
          if (typeof translationProvider!=='function' && !translationProviderUrl) return json(res,503,{error:'Chưa cấu hình nhà cung cấp dịch thuật. Chưa có nội dung nào được gửi đi.',code:'TRANSLATION_NOT_CONFIGURED'},headers);
          try {
            let result;
            if (typeof translationProvider==='function') {
              result=await translationProvider({text,sourceLanguage,targetLanguage,userId:user.id});
            } else {
              let base;
              try { base=new URL(translationProviderUrl); } catch { return json(res,503,{error:'Cấu hình dịch thuật không hợp lệ.',code:'TRANSLATION_CONFIG_INVALID'},headers); }
              const localHost=['localhost','127.0.0.1','::1'].includes(base.hostname);
              if (base.protocol!=='https:' && !(runtimeEnv!=='production' && base.protocol==='http:' && localHost)) return json(res,503,{error:'Nhà cung cấp dịch thuật phải sử dụng HTTPS.',code:'TRANSLATION_PROVIDER_HTTPS_REQUIRED'},headers);
              if (base.username || base.password || base.hash) return json(res,503,{error:'URL nhà cung cấp dịch thuật không hợp lệ.',code:'TRANSLATION_CONFIG_INVALID'},headers);
              if (!base.pathname.endsWith('/')) base.pathname += '/';
              const endpoint=new URL('translate',base);
              const providerResponse=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({q:text,source:sourceLanguage,target:targetLanguage,format:'text',...(translationApiKey?{api_key:translationApiKey}:{})}),signal:AbortSignal.timeout(15000),redirect:'error'});
              if (!providerResponse.ok) throw new Error(`Translation provider HTTP ${providerResponse.status}`);
              const payload=await providerResponse.json();
              result={translatedText:payload.translatedText,detectedLanguage:payload.detectedLanguage?.language||null};
            }
            const translatedText=typeof result==='string'?result:result?.translatedText;
            if (typeof translatedText!=='string' || !translatedText.trim() || translatedText.length>20000) throw new Error('Translation provider returned an invalid result');
            return json(res,200,{translatedText,sourceLanguage:result?.detectedLanguage||sourceLanguage,targetLanguage,provider:'configured',cached:false},headers);
          } catch {
            return json(res,502,{error:'Không thể dịch lúc này. Vui lòng thử lại sau; nội dung gốc vẫn được giữ nguyên.',code:'TRANSLATION_PROVIDER_FAILED'},headers);
          }
        }
        if (req.method === 'GET' && pathname === '/api/monetization/plans') {
          return json(res, 200, { currency:'USD', paymentMode:'manual_review', plans:[
            { code:'boost7', name:'Nổi bật 7 ngày', durationDays:7, amount:5 },
            { code:'boost14', name:'Nổi bật 14 ngày', durationDays:14, amount:9 },
            { code:'boost30', name:'Nổi bật 30 ngày', durationDays:30, amount:15 }
          ], note:'Giá thử nghiệm bằng USD. Chưa tích hợp cổng thanh toán; chỉ tạo yêu cầu, quản trị viên xác nhận sau khi kiểm tra thanh toán ngoài hệ thống.' }, headers);
        }
        if (req.method === 'GET' && pathname === '/api/meta/countries') {
          const rows = db.prepare(`SELECT country_code AS code,country_name AS name FROM listings WHERE is_demo=1 UNION SELECT country_code,country_name FROM country_policies ORDER BY name`).all();
          return json(res, 200, { countries: rows }, headers);
        }
        if (req.method === 'GET' && pathname === '/api/auth/me') return json(res, 200, { user: user ? { id: user.id, email: user.email, displayName: user.display_name, role: user.role } : null }, headers);
        if (req.method === 'POST' && pathname === '/api/auth/register') {
          if (!rateLimit(req, 'register', 5)) return json(res, 429, { error: 'Bạn thử quá nhiều lần. Vui lòng chờ rồi thử lại.' }, headers);
          const body = await parseBody(req);
          const email = cleanString(body.email, 254).toLowerCase();
          const displayName = cleanString(body.displayName, 70);
          const password = typeof body.password === 'string' ? body.password : '';
          if (!validEmail(email) || displayName.length < 2 || containsPublicContactDetails(displayName) || password.length < 12 || password.length > 128) return json(res, 400, { error: 'Vui lòng nhập email hợp lệ, tên từ 2 ký tự và mật khẩu từ 12 ký tự.' }, headers);
          if (!rateLimitSubject(req, 'register-email', email, 3, 60 * 60 * 1000)) return json(res, 429, { error: 'Email này đã có quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau.' }, headers);
          try {
            const result = db.prepare("INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES(?,?,?,'')").run(email, displayName, passwordHash(password));
            const userId = Number(result.lastInsertRowid);
            const token = issueEmailToken(userId,'verify_email',30*60*1000);
            const delivered = await deliverEmail({
              to: email, subject: 'Xác minh email GLOBAL HOME',
              text: `Mã xác minh GLOBAL HOME của bạn: ${token}. Mã hết hạn sau 30 phút. Gửi mã bằng POST /api/auth/verify-email với JSON {\"token\":\"...\"}. Nếu bạn không tạo tài khoản, hãy bỏ qua email này.`,
              purpose: 'verify_email', expiresInMinutes: 30
            });
            return json(res, 201, { ok: true, emailVerificationRequired: true, emailDeliveryConfigured: delivered, message: 'Tài khoản đã được tạo. Hãy xác minh email trước khi đăng nhập. Nếu chưa nhận được email, hãy yêu cầu gửi lại mã xác minh.' }, headers);
          } catch (e) {
            if (String(e.message).includes('UNIQUE')) return json(res, 409, { error: 'Email này đã được đăng ký.' }, headers);
            throw e;
          }
        }
        if (req.method === 'POST' && pathname === '/api/auth/resend-verification') {
          if (!rateLimit(req, 'resend-verification', 3)) return json(res,429,{error:'Bạn yêu cầu quá nhiều lần. Vui lòng thử lại sau.'},headers);
          const body = await parseBody(req); const email = cleanString(body.email,254).toLowerCase();
          if (validEmail(email) && !rateLimitSubject(req, 'resend-verification-email', email, 2, 30 * 60 * 1000)) return json(res,429,{error:'Email này đã nhận quá nhiều yêu cầu xác minh. Vui lòng thử lại sau.'},headers);
          if (validEmail(email)) {
            const account = db.prepare("SELECT id,email FROM users WHERE email=? AND email_verified_at=''").get(email);
            if (account) {
              const token = issueEmailToken(account.id,'verify_email',30*60*1000);
              await deliverEmail({to:account.email,subject:'Xác minh email GLOBAL HOME',text:`Mã xác minh GLOBAL HOME: ${token}. Hết hạn sau 30 phút. Gửi mã bằng POST /api/auth/verify-email với JSON {\"token\":\"...\"}.`,purpose:'verify_email',expiresInMinutes:30});
            }
          }
          return json(res,200,{ok:true,message:'Nếu email tồn tại và chưa xác minh, hướng dẫn sẽ được gửi.'},headers);
        }
        if (req.method === 'POST' && pathname === '/api/auth/verify-email') {
          if (!rateLimit(req,'verify-email',10)) return json(res,429,{error:'Quá nhiều lần xác minh. Vui lòng thử lại sau.'},headers);
          const body = await parseBody(req); const token = typeof body.token==='string' ? body.token : '';
          if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return json(res,400,{error:'Mã xác minh không hợp lệ hoặc đã hết hạn.'},headers);
          if (!rateLimitSubject(req, 'verify-token', token, 5, 30 * 60 * 1000)) return json(res,429,{error:'Mã này đã được thử quá nhiều lần. Vui lòng yêu cầu mã mới.'},headers);
          const hash = createHash('sha256').update(token).digest('hex'); const now=Date.now();
          const row = db.prepare("SELECT id,user_id FROM auth_email_tokens WHERE token_hash=? AND purpose='verify_email' AND used_at=0 AND expires_at>?").get(hash,now);
          if (!row) return json(res,400,{error:'Mã xác minh không hợp lệ hoặc đã hết hạn.'},headers);
          db.exec('BEGIN IMMEDIATE');
          try {
            const changed=db.prepare("UPDATE auth_email_tokens SET used_at=? WHERE id=? AND used_at=0 AND expires_at>?").run(now,row.id,now);
            if (!changed.changes) { db.exec('ROLLBACK'); return json(res,400,{error:'Mã xác minh đã được sử dụng hoặc hết hạn.'},headers); }
            db.prepare("UPDATE users SET email_verified_at=CURRENT_TIMESTAMP WHERE id=?").run(row.user_id);
            db.exec('COMMIT');
          } catch(error) { try{db.exec('ROLLBACK')}catch{} throw error; }
          return json(res,200,{ok:true,message:'Email đã được xác minh. Bạn có thể đăng nhập.'},headers);
        }
        if (req.method === 'POST' && pathname === '/api/auth/forgot-password') {
          if (!rateLimit(req,'forgot-password',3)) return json(res,429,{error:'Bạn yêu cầu quá nhiều lần. Vui lòng thử lại sau.'},headers);
          const body=await parseBody(req); const email=cleanString(body.email,254).toLowerCase();
          if (validEmail(email) && !rateLimitSubject(req, 'forgot-password-email', email, 2, 60 * 60 * 1000)) return json(res,429,{error:'Email này đã có quá nhiều yêu cầu khôi phục. Vui lòng thử lại sau.'},headers);
          if (validEmail(email)) {
            const account=db.prepare("SELECT id,email FROM users WHERE email=? AND email_verified_at<>''").get(email);
            if(account) {
              const token=issueEmailToken(account.id,'password_reset',20*60*1000);
              await deliverEmail({to:account.email,subject:'Đặt lại mật khẩu GLOBAL HOME',text:`Mã đặt lại mật khẩu GLOBAL HOME: ${token}. Mã hết hạn sau 20 phút. Gửi mã bằng POST /api/auth/reset-password với JSON {\"token\":\"...\",\"newPassword\":\"mật khẩu mới\"}. Nếu bạn không yêu cầu, hãy bỏ qua email này.`,purpose:'password_reset',expiresInMinutes:20});
            }
          }
          return json(res,200,{ok:true,message:'Nếu email đã xác minh tồn tại, hướng dẫn đặt lại mật khẩu sẽ được gửi.'},headers);
        }
        if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
          if (!rateLimit(req,'reset-password',5)) return json(res,429,{error:'Quá nhiều lần thử. Vui lòng thử lại sau.'},headers);
          const body=await parseBody(req); const token=typeof body.token==='string'?body.token:''; const newPassword=typeof body.newPassword==='string'?body.newPassword:'';
          if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || newPassword.length<12 || newPassword.length>128) return json(res,400,{error:'Mã không hợp lệ hoặc mật khẩu mới phải từ 12 đến 128 ký tự.'},headers);
          if (!rateLimitSubject(req, 'reset-token', token, 5, 30 * 60 * 1000)) return json(res,429,{error:'Mã khôi phục đã được thử quá nhiều lần. Vui lòng yêu cầu mã mới.'},headers);
          const hash=createHash('sha256').update(token).digest('hex'); const now=Date.now();
          const row=db.prepare("SELECT id,user_id FROM auth_email_tokens WHERE token_hash=? AND purpose='password_reset' AND used_at=0 AND expires_at>?").get(hash,now);
          if(!row) return json(res,400,{error:'Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.'},headers);
          db.exec('BEGIN IMMEDIATE');
          try {
            const changed=db.prepare("UPDATE auth_email_tokens SET used_at=? WHERE id=? AND used_at=0 AND expires_at>?").run(now,row.id,now);
            if(!changed.changes){db.exec('ROLLBACK');return json(res,400,{error:'Mã đặt lại mật khẩu đã được sử dụng hoặc hết hạn.'},headers);}
            db.prepare('UPDATE users SET password_hash=?,session_version=session_version+1 WHERE id=?').run(passwordHash(newPassword),row.user_id);
            db.prepare("UPDATE auth_email_tokens SET used_at=? WHERE user_id=? AND purpose='password_reset' AND used_at=0").run(now,row.user_id);
            db.exec('COMMIT');
          } catch(error){try{db.exec('ROLLBACK')}catch{} throw error;}
          return json(res,200,{ok:true,message:'Đã đặt lại mật khẩu. Tất cả phiên đăng nhập cũ đã bị thu hồi.'},headers);
        }
        if (req.method === 'POST' && pathname === '/api/auth/login') {
          // Layered throttling: per source IP and per IP+account pair.
          if (!rateLimit(req, 'login-ip', 10)) return json(res, 429, { error: 'Bạn thử đăng nhập quá nhiều lần. Vui lòng chờ.' }, headers);
          const body = await parseBody(req);
          const email = cleanString(body.email, 254).toLowerCase();
          const password = typeof body.password === 'string' ? body.password : '';
          if (!rateLimit(req, `login-account:${email || 'missing'}`, 5)) return json(res, 429, { error: 'Bạn đã thử đăng nhập tài khoản này quá nhiều lần. Vui lòng chờ 15 phút.' }, headers);
          const found = db.prepare('SELECT * FROM users WHERE email=?').get(email);
          // Always perform a password hash comparison on failed lookups; cap work for oversized passwords.
          const passwordOk = password.length <= 128
            ? passwordMatches(password, found ? found.password_hash : dummyPasswordHash)
            : passwordMatches('invalid-password-placeholder', dummyPasswordHash);
          if (!found || !passwordOk) return json(res, 401, { error: 'Email hoặc mật khẩu không đúng.' }, headers);
          if (!found.email_verified_at) return json(res, 403, { error: 'Bạn cần xác minh email trước khi đăng nhập.' }, headers);
          if (found.role === 'admin' && found.admin_totp_enabled) {
            if (!rateLimit(req, `admin-totp:${email}`, 5)) return json(res, 429, { error: 'Quá nhiều mã xác thực sai. Vui lòng chờ 15 phút.' }, headers);
            let adminSecret = '';
            try { adminSecret = decryptTotpSecret(found.admin_totp_secret_enc, totpEncryptionKey); } catch { return json(res, 503, { error: 'Không thể xác thực lớp bảo vệ quản trị. Cần kiểm tra SESSION_SECRET.' }, headers); }
            const totpStep = matchingFreshTotpStep(adminSecret, body.totpCode, found.admin_totp_last_step, clockNow());
            if (totpStep !== null) {
              const consumed = db.prepare('UPDATE users SET admin_totp_last_step=? WHERE id=? AND admin_totp_last_step<?').run(totpStep, found.id, totpStep);
              if (Number(consumed.changes) !== 1) return json(res, 401, { error: 'Mã xác thực đã được sử dụng. Hãy chờ mã mới.' }, headers);
            } else {
              const recoveryCode = typeof body.recoveryCode === 'string' ? body.recoveryCode.trim() : '';
              if (!/^[A-Za-z0-9_-]{12,32}$/.test(recoveryCode)) return json(res, 401, { error: 'Mã xác thực hai lớp hoặc mã dự phòng không đúng hoặc đã được sử dụng.' }, headers);
              let hashes = [];
              try { hashes = JSON.parse(found.admin_totp_recovery_hashes || '[]'); } catch { hashes = []; }
              const targetHash = createHash('sha256').update(recoveryCode).digest('hex');
              const matchIndex = Array.isArray(hashes) ? hashes.findIndex(hash => safeEqual(hash, targetHash)) : -1;
              if (matchIndex < 0) return json(res, 401, { error: 'Mã xác thực hai lớp hoặc mã dự phòng không đúng hoặc đã được sử dụng.' }, headers);
              hashes.splice(matchIndex, 1);
              db.prepare('UPDATE users SET admin_totp_recovery_hashes=? WHERE id=?').run(JSON.stringify(hashes), found.id);
            }
          }
          return json(res, 200, { user: { id: found.id, email: found.email, displayName: found.display_name, role: found.role } }, { ...headers, 'Set-Cookie': cookieHeader(makeSession(found, secret), secureCookie) });
        }
        if (req.method === 'GET' && pathname === '/api/admin/2fa/status') {
          requireAdmin(user);
          const state = db.prepare('SELECT admin_totp_enabled,admin_totp_recovery_hashes FROM users WHERE id=?').get(user.id);
          let recoveryCodesRemaining = 0; try { recoveryCodesRemaining = JSON.parse(state?.admin_totp_recovery_hashes || '[]').length; } catch {}
          return json(res, 200, { enabled: Boolean(state?.admin_totp_enabled), required: isProduction, method: 'TOTP authenticator app', recoveryCodesRemaining }, headers);
        }
        if (req.method === 'POST' && pathname === '/api/admin/2fa/setup') {
          requireAdmin(user);
          if (!rateLimit(req, `admin-2fa-setup:${user.id}`, 3)) return json(res,429,{error:'Quá nhiều lần thiết lập. Vui lòng thử lại sau 15 phút.'},headers);
          const state = db.prepare('SELECT admin_totp_enabled FROM users WHERE id=?').get(user.id);
          if (state?.admin_totp_enabled) return json(res, 409, { error: 'Xác thực hai lớp đã bật.' }, headers);
          const body = await parseBody(req);
          if (!passwordMatches(typeof body.password === 'string' ? body.password : '', db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id).password_hash)) return json(res, 401, { error: 'Mật khẩu quản trị không đúng.' }, headers);
          const totpSecret = base32Encode(randomBytes(20));
          db.prepare('UPDATE users SET admin_totp_pending_enc=? WHERE id=?').run(encryptTotpSecret(totpSecret,totpEncryptionKey),user.id);
          const label = encodeURIComponent(`GLOBAL HOME:${user.email}`);
          const uri = `otpauth://totp/${label}?secret=${totpSecret}&issuer=GLOBAL%20HOME&algorithm=SHA1&digits=6&period=30`;
          recordAdminAction(user,'admin_2fa_setup_started','account',user.id,'TOTP enrollment started');
          return json(res, 200, { secret:totpSecret, otpauthUri:uri, instructions:'Thêm khóa này vào ứng dụng xác thực (Google Authenticator, Microsoft Authenticator hoặc 1Password), sau đó xác nhận bằng mã 6 chữ số. Không chia sẻ khóa này.' }, headers);
        }
        if (req.method === 'POST' && pathname === '/api/admin/2fa/verify') {
          requireAdmin(user);
          if (!rateLimit(req, `admin-2fa-verify:${user.id}`, 5)) return json(res,429,{error:'Quá nhiều mã xác thực sai. Vui lòng thử lại sau 15 phút.'},headers);
          const body = await parseBody(req);
          const row = db.prepare('SELECT admin_totp_pending_enc FROM users WHERE id=?').get(user.id);
          if (!row?.admin_totp_pending_enc) return json(res, 409, { error: 'Chưa bắt đầu thiết lập xác thực hai lớp.' }, headers);
          let pending = ''; try { pending = decryptTotpSecret(row.admin_totp_pending_enc,totpEncryptionKey); } catch { return json(res,503,{error:'Không thể giải mã khóa xác thực. Kiểm tra SESSION_SECRET.'},headers); }
          const enrollmentStep = matchingFreshTotpStep(pending,body.code,-1,clockNow());
          if (enrollmentStep === null) return json(res, 400, { error: 'Mã xác thực không đúng, đã hết hạn hoặc đã được dùng.' }, headers);
          db.prepare("UPDATE users SET admin_totp_secret_enc=?,admin_totp_pending_enc='',admin_totp_enabled=1,admin_totp_last_step=?,session_version=session_version+1 WHERE id=?").run(row.admin_totp_pending_enc,enrollmentStep,user.id);
          recordAdminAction(user,'admin_2fa_enabled','account',user.id,'TOTP enabled');
          return json(res,200,{ok:true,enabled:true,message:'Đã bật xác thực hai lớp. Bạn cần mã 6 chữ số khi đăng nhập quản trị từ lần tiếp theo.'},{...headers,'Set-Cookie':clearCookieHeader(secureCookie)});
        }
        if (req.method === 'POST' && pathname === '/api/admin/2fa/recovery-codes') {
          requireAdmin(user);
          if (!rateLimit(req, `admin-2fa-recovery:${user.id}`, 3)) return json(res,429,{error:'Quá nhiều lần tạo mã dự phòng. Vui lòng thử lại sau.'},headers);
          const body = await parseBody(req);
          const account = db.prepare('SELECT password_hash,admin_totp_enabled,admin_totp_secret_enc FROM users WHERE id=?').get(user.id);
          if (!account?.admin_totp_enabled) return json(res,409,{error:'Bạn cần bật xác thực hai lớp trước.'},headers);
          if (!passwordMatches(typeof body.password === 'string' ? body.password : '', account.password_hash)) return json(res,401,{error:'Mật khẩu hiện tại không đúng.'},headers);
          let totpSecret = ''; try { totpSecret = decryptTotpSecret(account.admin_totp_secret_enc,totpEncryptionKey); } catch { return json(res,503,{error:'Không thể xác thực. Kiểm tra SESSION_SECRET.'},headers); }
          const freshStep = matchingFreshTotpStep(totpSecret,body.totpCode,db.prepare('SELECT admin_totp_last_step FROM users WHERE id=?').get(user.id).admin_totp_last_step,clockNow());
          if (freshStep === null) return json(res,401,{error:'Mã xác thực hai lớp không đúng, đã hết hạn hoặc đã được dùng.'},headers);
          const consumedStep = db.prepare('UPDATE users SET admin_totp_last_step=? WHERE id=? AND admin_totp_last_step<?').run(freshStep,user.id,freshStep);
          if (Number(consumedStep.changes)!==1) return json(res,409,{error:'Mã xác thực vừa được sử dụng. Hãy chờ mã mới.'},headers);
          const codes = Array.from({length:8},()=>randomBytes(9).toString('base64url'));
          const hashes = codes.map(code=>createHash('sha256').update(code).digest('hex'));
          db.prepare('UPDATE users SET admin_totp_recovery_hashes=? WHERE id=?').run(JSON.stringify(hashes),user.id);
          recordAdminAction(user,'admin_2fa_recovery_codes_regenerated','account',user.id,'8 one-time recovery codes generated');
          return json(res,200,{ok:true,codes,message:'Lưu các mã này ở nơi an toàn. Mỗi mã chỉ dùng được một lần; chúng sẽ không hiển thị lại.'},headers);
        }
        if (req.method === 'POST' && pathname === '/api/auth/change-password') {
          requireUser(user);
          if (!rateLimit(req, `password-change:${user.id}`, 5)) return json(res,429,{error:'Quá nhiều lần đổi mật khẩu. Vui lòng thử lại sau.'},headers);
          const body = await parseBody(req);
          const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
          const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
          const account = db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id);
          if (!passwordMatches(currentPassword,account.password_hash)) return json(res,401,{error:'Mật khẩu hiện tại không đúng.'},headers);
          if (newPassword.length < 12 || newPassword.length > 128 || newPassword === currentPassword) return json(res,400,{error:'Mật khẩu mới phải từ 12 đến 128 ký tự và khác mật khẩu hiện tại.'},headers);
          db.prepare('UPDATE users SET password_hash=?,session_version=session_version+1 WHERE id=?').run(passwordHash(newPassword),user.id);
          if (user.role === 'admin') recordAdminAction(user,'admin_password_changed','account',user.id,'Password changed; all sessions revoked');
          return json(res,200,{ok:true,message:'Đã đổi mật khẩu. Tất cả phiên đăng nhập cũ đã bị thu hồi; hãy đăng nhập lại.'},{...headers,'Set-Cookie':clearCookieHeader(secureCookie)});
        }
        if (req.method === 'POST' && pathname === '/api/auth/logout') {
          if (user) db.prepare('UPDATE users SET session_version=session_version+1 WHERE id=?').run(user.id);
          return json(res, 200, { ok: true }, { ...headers, 'Set-Cookie': clearCookieHeader(secureCookie) });
        }

        const listingImageUploadMatch = pathname.match(/^\/api\/my\/listings\/(\d+)\/images$/);
        if (req.method === 'POST' && listingImageUploadMatch) {
          requireUser(user);
          if (!rateLimit(req, `listing-image-upload:${user.id}`, 30, 60 * 60 * 1000)) return json(res,429,{error:'Bạn đã tải lên quá nhiều ảnh. Vui lòng thử lại sau.'},headers);
          const listingId = Number(listingImageUploadMatch[1]);
          const listing = db.prepare('SELECT id,user_id,images_json FROM listings WHERE id=?').get(listingId);
          if (!listing || listing.user_id !== user.id) return json(res,404,{error:'Không tìm thấy tin đăng của bạn.'},headers);
          let existing = []; try { existing = JSON.parse(listing.images_json || '[]'); } catch {}
          if (!Array.isArray(existing)) existing = [];
          if (existing.length >= MAX_LISTING_IMAGES) return json(res,400,{error:`Mỗi tin đăng tối đa ${MAX_LISTING_IMAGES} ảnh.`},headers);
          const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
          let extension = ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'})[mime];
          if (!extension) return json(res,415,{error:'Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.'},headers);
          const chunks = []; let total = 0; let tooLarge = false;
          for await (const chunk of req) { total += chunk.length; if (total > MAX_IMAGE_BYTES) { tooLarge = true; break; } chunks.push(chunk); }
          if (tooLarge) return json(res,413,{error:'Mỗi ảnh tối đa 5 MB.'},headers);
          const buffer = Buffer.concat(chunks);
          let processedImage;
          try { processedImage = await processListingImage(buffer,mime); extension=processedImage.extension; } catch { return json(res,400,{error:'Ảnh không hợp lệ, vượt giới hạn hoặc không thể xử lý an toàn.'},headers); }
          const safeBuffer = processedImage.buffer;
          const fileName = `${randomBytes(16).toString('hex')}.${extension}`;
          const filePath = path.join(uploadDir,fileName);
          await writeFile(filePath,safeBuffer,{flag:'wx',mode:0o600});
          const imageUrl = `/uploads/${fileName}`;
          let updated;
          try {
            // Re-read and update under a write lock so simultaneous uploads cannot
            // exceed the per-listing limit or silently overwrite another image.
            db.exec('BEGIN IMMEDIATE');
            const current = db.prepare('SELECT user_id,images_json FROM listings WHERE id=?').get(listingId);
            if (!current || current.user_id !== user.id) throw Object.assign(new Error('Không tìm thấy tin đăng của bạn.'),{status:404});
            let currentImages=[]; try { currentImages=JSON.parse(current.images_json||'[]'); } catch {}
            if (!Array.isArray(currentImages)) currentImages=[];
            if (currentImages.length >= MAX_LISTING_IMAGES) throw Object.assign(new Error(`Mỗi tin đăng tối đa ${MAX_LISTING_IMAGES} ảnh.`),{status:400});
            updated=[...currentImages,imageUrl];
            db.prepare('UPDATE listings SET images_json=? WHERE id=? AND user_id=?').run(JSON.stringify(updated),listingId,user.id);
            db.exec('COMMIT');
          } catch (error) {
            try { db.exec('ROLLBACK'); } catch {}
            try { await unlink(filePath); } catch {}
            if (error?.status) return json(res,error.status,{error:error.message},headers);
            throw error;
          }
          return json(res,201,{ok:true,imageUrl,images:updated,message:'Ảnh đã được xoay đúng chiều, tối ưu kích thước, nén và loại bỏ siêu dữ liệu riêng tư.'},headers);
        }

        const listingImageManageMatch = pathname.match(/^\/api\/my\/listings\/(\d+)\/images\/(\d+)$/);
        if (listingImageManageMatch && ['DELETE','PUT'].includes(req.method)) {
          requireUser(user);
          const listingId=Number(listingImageManageMatch[1]), imageIndex=Number(listingImageManageMatch[2]);
          if (!Number.isInteger(imageIndex) || imageIndex<0 || imageIndex>=MAX_LISTING_IMAGES) return json(res,400,{error:'Chỉ số ảnh không hợp lệ.'},headers);
          const listing=db.prepare('SELECT user_id,images_json FROM listings WHERE id=?').get(listingId);
          if (!listing || listing.user_id!==user.id) return json(res,404,{error:'Không tìm thấy tin đăng của bạn.'},headers);
          let current=[]; try { current=JSON.parse(listing.images_json||'[]'); } catch {}
          if (!Array.isArray(current) || !current[imageIndex]) return json(res,404,{error:'Không tìm thấy ảnh trong tin đăng.'},headers);
          let replacementPath=null, replacementUrl=null;
          if (req.method==='PUT') {
            if (!rateLimit(req,`listing-image-replace:${user.id}`,30,60*60*1000)) return json(res,429,{error:'Bạn đã thay ảnh quá nhiều lần. Vui lòng thử lại sau.'},headers);
            const mime=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
            let extension=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'})[mime];
            if (!extension) return json(res,415,{error:'Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.'},headers);
            const chunks=[]; let total=0;
            for await (const chunk of req) { total+=chunk.length; if(total>MAX_IMAGE_BYTES) return json(res,413,{error:'Mỗi ảnh tối đa 5 MB.'},headers); chunks.push(chunk); }
            const raw=Buffer.concat(chunks);
            let processedImage; try { processedImage=await processListingImage(raw,mime); extension=processedImage.extension; } catch { return json(res,400,{error:'Ảnh không hợp lệ, vượt giới hạn hoặc không thể xử lý an toàn.'},headers); }
            const clean=processedImage.buffer;
            const name=`${randomBytes(16).toString('hex')}.${extension}`; replacementPath=path.join(uploadDir,name); replacementUrl=`/uploads/${name}`;
            await writeFile(replacementPath,clean,{flag:'wx',mode:0o600});
          }
          let oldUrl;
          try { db.exec('BEGIN IMMEDIATE'); const fresh=db.prepare('SELECT user_id,images_json FROM listings WHERE id=?').get(listingId); if(!fresh||fresh.user_id!==user.id) throw Object.assign(new Error('Không tìm thấy tin đăng của bạn.'),{status:404}); let freshImages=[]; try{freshImages=JSON.parse(fresh.images_json||'[]');}catch{} if(!Array.isArray(freshImages)||!freshImages[imageIndex]) throw Object.assign(new Error('Ảnh đã thay đổi hoặc không còn tồn tại. Hãy tải lại tin đăng.'),{status:409}); oldUrl=freshImages[imageIndex]; if(req.method==='DELETE')freshImages.splice(imageIndex,1);else freshImages[imageIndex]=replacementUrl; current=freshImages; db.prepare('UPDATE listings SET images_json=? WHERE id=? AND user_id=?').run(JSON.stringify(current),listingId,user.id); db.exec('COMMIT'); }
          catch(error){try{db.exec('ROLLBACK');}catch{} if(replacementPath){try{await unlink(replacementPath);}catch{}} if(error.status)return json(res,error.status,{error:error.message},headers); throw error;}
          const oldMatch=typeof oldUrl==='string'?oldUrl.match(/^\/uploads\/([a-f0-9]{32}\.(?:jpg|png|webp))$/):null;
          if(oldMatch && !current.includes(oldUrl)){try{await unlink(path.join(uploadDir,oldMatch[1]));}catch{}}
          return json(res,200,{ok:true,images:current,message:req.method==='DELETE'?'Đã xóa ảnh khỏi tin đăng.':'Đã thay ảnh trong tin đăng.'},headers);
        }

        if (req.method === 'GET' && (pathname === '/api/geocode/search' || pathname === '/api/geocode/reverse')) {
          requireUser(user);
          if (!rateLimit(req,`geocode:${user.id}`,10,60*1000)) return json(res,429,{error:'Bạn thao tác vị trí quá nhanh. Vui lòng thử lại sau.'},headers);
          const reverse=pathname.endsWith('/reverse');
          const query=reverse?`${url.searchParams.get('lat')||''},${url.searchParams.get('lon')||''}`:cleanString(url.searchParams.get('q'),180);
          if ((!reverse && query.length<3) || (reverse && (!/^[-+]?\d{1,2}(?:\.\d+)?\s*,\s*[-+]?\d{1,3}(?:\.\d+)?$/.test(query)))) return json(res,400,{error:'Địa chỉ hoặc tọa độ chưa hợp lệ.'},headers);
          let reverseCoordinates=null;
          if(reverse){const values=query.split(',').map(Number);if(values.length!==2||!values.every(Number.isFinite)||values[0] < -90||values[0]>90||values[1] < -180||values[1]>180)return json(res,400,{error:'Tọa độ không hợp lệ.'},headers);reverseCoordinates=values;}
          const cacheKey=`${reverse?'r':'s'}:${query.toLowerCase()}`;
          let result=geocodeCache.get(cacheKey);
          if(!result){
            try {
              if(typeof geocodeProvider==='function') result=await geocodeProvider({reverse,query});
              else {
                const previous=geocodeQueue; let releaseQueue; geocodeQueue=new Promise(resolve=>{releaseQueue=resolve;}); await previous;
                try {
                  const wait=Math.max(0,geocodeNextAllowedAt-Date.now()); if(wait) await new Promise(resolve=>setTimeout(resolve,wait)); geocodeNextAllowedAt=Date.now()+1100;
                  const endpoint=new URL(reverse?'https://nominatim.openstreetmap.org/reverse':'https://nominatim.openstreetmap.org/search');
                  endpoint.searchParams.set('format','jsonv2'); endpoint.searchParams.set('addressdetails','1');
                  if(reverse){const [lat,lon]=reverseCoordinates; endpoint.searchParams.set('lat',String(lat)); endpoint.searchParams.set('lon',String(lon));}
                  else {endpoint.searchParams.set('q',query);endpoint.searchParams.set('limit','5');}
                  const response=await fetch(endpoint,{headers:{'Accept':'application/json','User-Agent':`GLOBAL HOME/7.0.18${geocodingContact?` (contact: ${geocodingContact})`:''}`,...(publicOrigin?{Referer:publicOrigin+'/'}:{})},signal:AbortSignal.timeout(10000),redirect:'error'});
                  if(!response.ok) throw new Error(`Geocoder HTTP ${response.status}`); result=await response.json();
                } finally { releaseQueue(); }
              }
              if(reverse){const item=Array.isArray(result)?result[0]:result; result=item?{latitude:Number(item.lat??item.latitude),longitude:Number(item.lon??item.longitude),displayName:item.display_name||item.displayName||'',address:item.address||{}}:null;}
              else result=(Array.isArray(result)?result:[]).slice(0,5).map(item=>({latitude:Number(item.lat??item.latitude),longitude:Number(item.lon??item.longitude),displayName:item.display_name||item.displayName||'',address:item.address||{}})).filter(item=>Number.isFinite(item.latitude)&&item.latitude>=-90&&item.latitude<=90&&Number.isFinite(item.longitude)&&item.longitude>=-180&&item.longitude<=180);
              geocodeCache.set(cacheKey,result); if(geocodeCache.size>200)geocodeCache.delete(geocodeCache.keys().next().value);
            } catch { return json(res,502,{error:'Không thể tìm vị trí lúc này. Bạn vẫn có thể chọn ghim thủ công trên bản đồ.'},headers); }
          }
          return json(res,200,{results:reverse?(result?[result]:[]):(result||[]),result:reverse?result:undefined,provider:'OpenStreetMap Nominatim',attribution:'© OpenStreetMap contributors'},headers);
        }

        if (req.method === 'GET' && pathname === '/api/listings') {
          if (!rateLimit(req, 'public-listing-search', 120, 60 * 1000)) return json(res,429,{error:'Bạn đang tìm kiếm quá nhanh. Vui lòng chờ một phút rồi thử lại.',code:'SEARCH_RATE_LIMIT'},headers);
          const terms = [];
          const args = [];
          terms.push("status='approved'");
          terms.push("(is_demo=1 OR EXISTS (SELECT 1 FROM country_policies cp WHERE cp.country_code=listings.country_code AND cp.enabled=1 AND cp.expires_at>=?))");
          args.push(new Date().toISOString().slice(0,10));
          const q = cleanString(url.searchParams.get('q'), 100);
          // Multi-word search: match useful terms independently, then rank results
          // by field relevance below. SQL values remain parameterized.
          const expandedSearch = expandCrossLanguageSearch(q);
          const searchTokens = expandedSearch.tokens;
          const expandedSearchTokens = expandedSearch.expandedTokens;
          const sqlSearchTerms = expandedSearch.sqlTerms;
          if (sqlSearchTerms.length) {
            terms.push(`(${sqlSearchTerms.map(() => '(title LIKE ? OR description LIKE ? OR city LIKE ? OR area LIKE ? OR country_name LIKE ?)').join(' OR ')})`);
            for (const token of sqlSearchTerms) { const v = `%${token}%`; args.push(v,v,v,v,v); }
          }
          const country = cleanString(url.searchParams.get('country'), 2).toUpperCase();
          if (/^[A-Z]{2}$/.test(country)) { terms.push('country_code=?'); args.push(country); }
          const city = cleanString(url.searchParams.get('city'), 80);
          if (city) { terms.push('city LIKE ?'); args.push(`%${city}%`); }
          const type = cleanString(url.searchParams.get('type'), 30);
          if (LISTING_TYPES.has(type)) { const matchingTypes=listingTypesForCategory(type); terms.push(`type IN (${matchingTypes.map(()=>'?').join(',')})`); args.push(...matchingTypes); }
          const deal = cleanString(url.searchParams.get('deal'), 30);
          if (DEAL_TYPES.has(deal)) { terms.push('deal=?'); args.push(deal); }
          const currencyRaw = url.searchParams.get('currency');
          const currency = cleanString(currencyRaw, 3).toUpperCase();
          if (currencyRaw && !/^[A-Z]{3}$/i.test(currencyRaw.trim())) return json(res, 400, { error: 'Mã tiền tệ phải gồm đúng 3 chữ cái, ví dụ USD hoặc VND.', code: 'INVALID_CURRENCY' }, headers);
          if (currency) terms.push('currency=?'), args.push(currency);
          // Numeric price bounds are meaningful only inside one currency.
          const minRaw = url.searchParams.get('minPrice');
          const maxRaw = url.searchParams.get('maxPrice');
          if ((minRaw || maxRaw) && !currency) return json(res, 400, { error: 'Hãy chọn mã tiền tệ trước khi lọc theo khoảng giá để tránh so sánh sai giữa các đồng tiền.', code: 'CURRENCY_REQUIRED_FOR_PRICE_FILTER' }, headers);
          const minText = minRaw === null ? '' : minRaw.trim();
          const maxText = maxRaw === null ? '' : maxRaw.trim();
          const numericPrice = /^(?:\d+)(?:\.\d+)?$/;
          if (minText && !numericPrice.test(minText)) return json(res, 400, { error: 'Giá tối thiểu phải là số không âm hợp lệ.', code: 'INVALID_MIN_PRICE' }, headers);
          if (maxText && !numericPrice.test(maxText)) return json(res, 400, { error: 'Giá tối đa phải là số không âm hợp lệ.', code: 'INVALID_MAX_PRICE' }, headers);
          const min = minText ? Number(minText) : null;
          const max = maxText ? Number(maxText) : null;
          if ((min !== null && !Number.isFinite(min)) || (max !== null && !Number.isFinite(max))) return json(res, 400, { error: 'Khoảng giá vượt giới hạn hợp lệ.', code: 'PRICE_OUT_OF_RANGE' }, headers);
          if (min !== null && max !== null && min > max) return json(res, 400, { error: 'Giá tối thiểu không được lớn hơn giá tối đa.', code: 'INVALID_PRICE_RANGE' }, headers);
          if (min !== null) { terms.push('price>=?'); args.push(min); }
          if (max !== null) { terms.push('price<=?'); args.push(max); }
          const nearLatRaw=url.searchParams.get('latitude'), nearLonRaw=url.searchParams.get('longitude'), radiusRaw=url.searchParams.get('radiusKm');
          const hasDistance=nearLatRaw!==null||nearLonRaw!==null||radiusRaw!==null;
          let nearLat=null,nearLon=null,radiusKm=null;
          if(hasDistance){ nearLat=Number(nearLatRaw); nearLon=Number(nearLonRaw); radiusKm=Number(radiusRaw); if(!Number.isFinite(nearLat)||nearLat < -90||nearLat>90||!Number.isFinite(nearLon)||nearLon < -180||nearLon>180||!Number.isFinite(radiusKm)||radiusKm<1||radiusKm>200) return json(res,400,{error:'Tìm quanh đây cần tọa độ hợp lệ và bán kính từ 1 đến 200 km.'},headers); }
          const rows = db.prepare(`SELECT listings.*, EXISTS(SELECT 1 FROM promotions p WHERE p.listing_id=listings.id AND p.status='paid' AND p.expires_at>=date('now')) AS featured FROM listings WHERE ${terms.join(' AND ')} ORDER BY featured DESC,created_at DESC,id DESC LIMIT ${hasDistance?1000:100}`).all(...args);
          let listings=rows.map(safePublicListing);
          if (user?.id) { const blocked=db.prepare('SELECT blocked_user_id FROM user_blocks WHERE blocker_id=?').all(user.id).map(x=>x.blocked_user_id); if(blocked.length) listings=listings.filter(item=>!blocked.includes(Number(item.ownerUserId))); }
          if (searchTokens.length) {
            const normalized = value => String(value || '').normalize('NFKC').toLocaleLowerCase();
            listings = listings.map(item => {
              const fields = [[normalized(item.title),8],[normalized(item.city),5],[normalized(item.area),4],[normalized(item.countryName),3],[normalized(item.description),1],[normalized(item.type),4],[normalized(item.deal),3]];
              let score = 0;
              for (const token of searchTokens) for (const [value,weight] of fields) if (value.includes(token)) score += weight;
              for (const token of expandedSearchTokens) {
                if (searchTokens.includes(token)) continue;
                for (const [value,weight] of fields) if (value.includes(token)) score += Math.max(1, Math.floor(weight * 0.55));
              }
              const phrase = normalized(q).trim();
              if (phrase && fields.some(([value]) => value.includes(phrase))) score += 6;
              return { ...item, relevanceScore: score };
            }).filter(item => item.relevanceScore > 0);
          }
          if(hasDistance){ const rad=value=>value*Math.PI/180; const distance=(a,b)=>{const dLat=rad(a.latitude-nearLat),dLon=rad(b.longitude-nearLon),x=Math.sin(dLat/2)**2+Math.cos(rad(nearLat))*Math.cos(rad(a.latitude))*Math.sin(dLon/2)**2;return 6371*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));}; listings=listings.filter(item=>Number.isFinite(item.latitude)&&Number.isFinite(item.longitude)).map(item=>({...item,distanceKm:Number(distance(item,{latitude:nearLat,longitude:nearLon}).toFixed(2))})).filter(item=>item.distanceKm<=radiusKm); }
          if (searchTokens.length) listings.sort((a,b)=>Number(Boolean(b.featured))-Number(Boolean(a.featured)) || b.relevanceScore-a.relevanceScore || (hasDistance ? a.distanceKm-b.distanceKm : String(b.createdAt||'').localeCompare(String(a.createdAt||''))));
          else if(hasDistance) listings.sort((a,b)=>a.distanceKm-b.distanceKm);
          return json(res, 200, { listings, count: listings.length, ...(searchTokens.length?{search:{mode:'weighted-keyword-relevance',crossLanguage:true,tokens:searchTokens,expandedTokenCount:expandedSearchTokens.length,matchedConcepts:expandedSearch.concepts}}:{}), ...(hasDistance?{radiusKm,center:{latitude:nearLat,longitude:nearLon}}:{}) }, headers);

        }
        const listingMatch = pathname.match(/^\/api\/listings\/(\d+)$/);
        if (req.method === 'GET' && listingMatch) {
          if (!rateLimit(req, 'public-listing-detail', 180, 60 * 1000)) return json(res,429,{error:'Bạn mở quá nhiều tin trong thời gian ngắn. Vui lòng chờ một phút rồi thử lại.',code:'DETAIL_RATE_LIMIT'},headers);
          const row = db.prepare("SELECT * FROM listings WHERE id=? AND status='approved' AND (is_demo=1 OR EXISTS (SELECT 1 FROM country_policies cp WHERE cp.country_code=listings.country_code AND cp.enabled=1 AND cp.expires_at>=?))").get(Number(listingMatch[1]),new Date().toISOString().slice(0,10));
          if (!row) return json(res, 404, { error: 'Không tìm thấy tin đăng.' }, headers);
          return json(res, 200, { listing: safePublicListing(row) }, headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/notifications') {
          requireUser(user);
          const notifications=db.prepare(`SELECT n.id,n.type,n.title,n.body,n.conversation_id AS conversationId,n.read_at AS readAt,n.created_at AS createdAt,actor.display_name AS actorName,l.title AS listingTitle FROM notifications n LEFT JOIN users actor ON actor.id=n.actor_user_id LEFT JOIN conversations c ON c.id=n.conversation_id LEFT JOIN listings l ON l.id=c.listing_id WHERE n.user_id=? ORDER BY n.id DESC LIMIT 100`).all(user.id);
          const unreadCount=db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE user_id=? AND read_at=''").get(user.id).count;
          return json(res,200,{notifications,unreadCount},headers);
        }
        const notificationReadMatch=pathname.match(/^\/api\/my\/notifications\/(\d+)\/read$/);
        if(notificationReadMatch && req.method==='POST'){
          requireUser(user);
          const changed=db.prepare("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND read_at=''").run(Number(notificationReadMatch[1]),user.id);
          if(!changed.changes && !db.prepare('SELECT 1 FROM notifications WHERE id=? AND user_id=?').get(Number(notificationReadMatch[1]),user.id))return json(res,404,{error:'Không tìm thấy thông báo.'},headers);
          return json(res,200,{ok:true},headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/conversations') {
          requireUser(user);
          const rows=db.prepare(`SELECT c.id,c.listing_id AS listingId,c.status,c.created_at AS createdAt,c.updated_at AS updatedAt,
            l.title AS listingTitle,CASE WHEN c.buyer_id=? THEN owner.display_name ELSE buyer.display_name END AS otherParticipant,
            (SELECT body FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) AS lastMessage,
            (SELECT created_at FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) AS lastMessageAt
            FROM conversations c JOIN listings l ON l.id=c.listing_id JOIN users buyer ON buyer.id=c.buyer_id JOIN users owner ON owner.id=c.owner_id
            WHERE c.buyer_id=? OR c.owner_id=? ORDER BY c.updated_at DESC,c.id DESC LIMIT 100`).all(user.id,user.id,user.id);
          return json(res,200,{conversations:rows},headers);
        }
        const conversationMatch=pathname.match(/^\/api\/my\/conversations\/(\d+)(?:\/messages)?$/);
        if (conversationMatch && req.method==='GET' && pathname.endsWith('/messages')) {
          requireUser(user); const id=Number(conversationMatch[1]);
          const conversation=db.prepare('SELECT id,status FROM conversations WHERE id=? AND (buyer_id=? OR owner_id=?)').get(id,user.id,user.id);
          if(!conversation)return json(res,404,{error:'Không tìm thấy cuộc trò chuyện.'},headers);
          const blocked=db.prepare('SELECT 1 FROM conversation_blocks b JOIN conversations c ON c.id=? WHERE (b.blocker_id=? AND b.blocked_user_id=CASE WHEN c.buyer_id=? THEN c.owner_id ELSE c.buyer_id END) OR (b.blocker_id=CASE WHEN c.buyer_id=? THEN c.owner_id ELSE c.buyer_id END AND b.blocked_user_id=?) LIMIT 1').get(id,user.id,user.id,user.id,user.id);
          if(blocked)return json(res,403,{error:'Cuộc trò chuyện này đã bị chặn. Không thể tiếp tục xem hoặc gửi tin nhắn.'},headers);
          const messages=db.prepare(`SELECT m.id,m.sender_id AS senderId,u.display_name AS senderName,m.body,m.created_at AS createdAt FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=? ORDER BY m.id ASC LIMIT 200`).all(id);
          return json(res,200,{conversation,messages:messages.map(m=>({...m,isMine:m.senderId===user.id}))},headers);
        }
        if (conversationMatch && req.method==='POST' && !pathname.endsWith('/messages')) {
          requireUser(user); const id=Number(conversationMatch[1]);
          if(!rateLimit(req,`message-send:${user.id}`,30,60*60*1000))return json(res,429,{error:'Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau.'},headers);
          const body=await parseBody(req);const message=cleanString(body.message,2000);
          if(message.length<1)return json(res,400,{error:'Tin nhắn không được để trống.'},headers);
          const conversation=db.prepare("SELECT id,status FROM conversations WHERE id=? AND (buyer_id=? OR owner_id=?)").get(id,user.id,user.id);
          if(!conversation)return json(res,404,{error:'Không tìm thấy cuộc trò chuyện.'},headers);
          if(conversation.status!=='open')return json(res,409,{error:'Cuộc trò chuyện đã đóng.'},headers);
          const blocked=db.prepare('SELECT 1 FROM conversation_blocks b JOIN conversations c ON c.id=? WHERE (b.blocker_id=? AND b.blocked_user_id=CASE WHEN c.buyer_id=? THEN c.owner_id ELSE c.buyer_id END) OR (b.blocker_id=CASE WHEN c.buyer_id=? THEN c.owner_id ELSE c.buyer_id END AND b.blocked_user_id=?) LIMIT 1').get(id,user.id,user.id,user.id,user.id);
          if(blocked)return json(res,403,{error:'Không thể gửi tin nhắn trong cuộc trò chuyện đã bị chặn.'},headers);
          db.exec('BEGIN IMMEDIATE');
          try {
            const result=db.prepare('INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)').run(id,user.id,message);
            const recipient=db.prepare('SELECT CASE WHEN buyer_id=? THEN owner_id ELSE buyer_id END AS id FROM conversations WHERE id=?').get(user.id,id).id;
            db.prepare('INSERT INTO notifications(user_id,actor_user_id,conversation_id,message_id,type,title,body) VALUES(?,?,?,?,?,?,?)').run(recipient,user.id,id,Number(result.lastInsertRowid),'new_message','Bạn có tin nhắn mới',message.slice(0,180));
            db.prepare('UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?').run(id);
            db.exec('COMMIT');
            return json(res,201,{ok:true,messageId:Number(result.lastInsertRowid),message:'Đã gửi tin nhắn riêng.'},headers);
          } catch(error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
        }
        if (req.method==='POST' && /^\/api\/listings\/\d+\/conversations$/.test(pathname)) {
          requireUser(user); const listingId=Number(pathname.split('/')[3]);
          if(!rateLimit(req,`conversation-create:${user.id}`,10,60*60*1000))return json(res,429,{error:'Bạn tạo cuộc trò chuyện quá nhanh. Vui lòng thử lại sau.'},headers);
          const body=await parseBody(req);const message=cleanString(body.message,2000);
          if(message.length<10)return json(res,400,{error:'Tin nhắn đầu tiên cần ít nhất 10 ký tự.'},headers);
          const listing=db.prepare("SELECT id,user_id,title FROM listings WHERE id=? AND status='approved' AND is_demo=0 AND user_id IS NOT NULL AND (is_demo=1 OR EXISTS(SELECT 1 FROM country_policies cp WHERE cp.country_code=listings.country_code AND cp.enabled=1 AND cp.expires_at>=?))").get(listingId,new Date().toISOString().slice(0,10));
          if(!listing)return json(res,404,{error:'Tin đăng không tồn tại hoặc chưa được phép hiển thị.'},headers);
          if(listing.user_id===user.id)return json(res,400,{error:'Bạn không thể nhắn tin cho chính mình.'},headers);
          const blockedUser=db.prepare('SELECT 1 FROM conversation_blocks WHERE (blocker_id=? AND blocked_user_id=?) OR (blocker_id=? AND blocked_user_id=?) LIMIT 1').get(user.id,listing.user_id,listing.user_id,user.id);
          if(blockedUser)return json(res,403,{error:'Bạn không thể bắt đầu cuộc trò chuyện với tài khoản này.'},headers);
          db.exec('BEGIN IMMEDIATE');
          try {
            let conversation=db.prepare('SELECT id,status FROM conversations WHERE listing_id=? AND buyer_id=?').get(listingId,user.id);
            if(!conversation){const result=db.prepare('INSERT INTO conversations(listing_id,buyer_id,owner_id) VALUES(?,?,?)').run(listingId,user.id,listing.user_id);conversation={id:Number(result.lastInsertRowid),status:'open'};}
            if(conversation.status!=='open') { db.exec('ROLLBACK'); return json(res,409,{error:'Cuộc trò chuyện trước đã đóng. Hiện chưa thể mở lại.'},headers); }
            const result=db.prepare('INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)').run(conversation.id,user.id,message);
            db.prepare('INSERT INTO notifications(user_id,actor_user_id,conversation_id,message_id,type,title,body) VALUES(?,?,?,?,?,?,?)').run(listing.user_id,user.id,conversation.id,Number(result.lastInsertRowid),'new_message','Bạn có tin nhắn hỏi về tin đăng',message.slice(0,180));
            void sendExpoPush(listing.user_id,'Bạn có tin nhắn mới',message.slice(0,180),{conversationId:conversation.id,listingId});
            db.prepare('UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?').run(conversation.id);
            db.exec('COMMIT');
            return json(res,201,{ok:true,conversationId:conversation.id,messageId:Number(result.lastInsertRowid),message:'Đã gửi tin nhắn riêng cho người đăng tin.'},headers);
          } catch(error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
        }
        const conversationCompleteMatch=pathname.match(/^\/api\/my\/conversations\/(\d+)\/complete$/);
        if(conversationCompleteMatch && req.method==='POST'){
          requireUser(user);const id=Number(conversationCompleteMatch[1]);
          const conversation=db.prepare("SELECT id,buyer_id,owner_id,status,buyer_completed_at,owner_completed_at,completed_at FROM conversations WHERE id=? AND (buyer_id=? OR owner_id=?)").get(id,user.id,user.id);
          if(!conversation)return json(res,404,{error:'Không tìm thấy cuộc trò chuyện.'},headers);
          if(conversation.status==='closed')return json(res,409,{error:'Cuộc trò chuyện đã đóng; không thể xác nhận hoàn tất.'},headers);
          if(conversation.completed_at)return json(res,200,{ok:true,completed:true,message:'Hai bên đã xác nhận hoàn tất.'},headers);
          const column=conversation.buyer_id===user.id?'buyer_completed_at':'owner_completed_at';
          db.prepare(`UPDATE conversations SET ${column}=CURRENT_TIMESTAMP,completed_at=CASE WHEN ${column==='buyer_completed_at'?'owner_completed_at':'buyer_completed_at'}<>'' THEN CURRENT_TIMESTAMP ELSE '' END,updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(id);
          const updated=db.prepare('SELECT buyer_completed_at,owner_completed_at,completed_at FROM conversations WHERE id=?').get(id);
          return json(res,200,{ok:true,completed:Boolean(updated.completed_at),buyerConfirmed:Boolean(updated.buyer_completed_at),ownerConfirmed:Boolean(updated.owner_completed_at),message:updated.completed_at?'Hai bên đã xác nhận hoàn tất. Bạn có thể đánh giá đối phương.':'Đã ghi nhận xác nhận của bạn. Cần người còn lại xác nhận để mở đánh giá.'},headers);
        }
        const conversationReviewMatch=pathname.match(/^\/api\/my\/conversations\/(\d+)\/reviews$/);
        if(conversationReviewMatch && req.method==='POST'){
          requireUser(user);const id=Number(conversationReviewMatch[1]);
          if(!rateLimit(req,`reputation-review:${user.id}`,10,60*60*1000))return json(res,429,{error:'Bạn gửi đánh giá quá nhanh. Vui lòng thử lại sau.'},headers);
          const conversation=db.prepare('SELECT id,buyer_id,owner_id,completed_at FROM conversations WHERE id=? AND (buyer_id=? OR owner_id=?)').get(id,user.id,user.id);
          if(!conversation)return json(res,404,{error:'Không tìm thấy cuộc trò chuyện.'},headers);
          if(!conversation.completed_at)return json(res,409,{error:'Chỉ có thể đánh giá sau khi cả hai bên xác nhận hoàn tất.'},headers);
          const payload=await parseBody(req);
          const rating=Number(payload.rating);const comment=cleanString(payload.comment,1000);
          if(!Number.isInteger(rating)||rating<1||rating>5)return json(res,400,{error:'Điểm đánh giá phải từ 1 đến 5 sao.'},headers);
          if(comment.length>0&&comment.length<10)return json(res,400,{error:'Nội dung đánh giá cần ít nhất 10 ký tự hoặc để trống.'},headers);
          if(containsPublicContactDetails(comment))return json(res,400,{error:'Không đưa số điện thoại, email, đường dẫn hoặc tài khoản nhắn tin vào đánh giá công khai.'},headers);
          const revieweeId=conversation.buyer_id===user.id?conversation.owner_id:conversation.buyer_id;
          try{const result=db.prepare('INSERT INTO reputation_reviews(conversation_id,reviewer_id,reviewee_id,rating,comment) VALUES(?,?,?,?,?)').run(id,user.id,revieweeId,rating,comment);return json(res,201,{ok:true,id:Number(result.lastInsertRowid),status:'pending',message:'Đã gửi đánh giá. Đánh giá sẽ hiển thị sau khi được kiểm duyệt.'},headers);}
          catch(error){if(String(error.message).includes('UNIQUE'))return json(res,409,{error:'Bạn đã đánh giá người này trong cuộc trò chuyện này.'},headers);throw error;}
        }
        if(req.method==='GET' && pathname==='/api/my/reviews'){
          requireUser(user);const reviews=db.prepare(`SELECT r.id,r.conversation_id AS conversationId,r.reviewee_id AS revieweeId,u.display_name AS revieweeName,r.rating,r.comment,r.status,r.created_at AS createdAt FROM reputation_reviews r JOIN users u ON u.id=r.reviewee_id WHERE r.reviewer_id=? ORDER BY r.id DESC LIMIT 100`).all(user.id);return json(res,200,{reviews},headers);
        }
        const publicReviewsMatch=pathname.match(/^\/api\/users\/(\d+)\/reviews$/);
        if(req.method==='GET' && publicReviewsMatch){
          if(!rateLimit(req,'public-user-reviews',120,60*1000))return json(res,429,{error:'Bạn xem đánh giá quá nhanh. Vui lòng chờ một phút rồi thử lại.',code:'PUBLIC_REVIEW_RATE_LIMIT'},headers);
          const targetId=Number(publicReviewsMatch[1]);const summary=db.prepare("SELECT COUNT(*) AS count,ROUND(AVG(rating),2) AS average FROM reputation_reviews WHERE reviewee_id=? AND status='approved'").get(targetId);
          const reviews=db.prepare("SELECT r.id,r.rating,r.comment,r.created_at AS createdAt,u.display_name AS reviewerName FROM reputation_reviews r JOIN users u ON u.id=r.reviewer_id WHERE r.reviewee_id=? AND r.status='approved' ORDER BY r.id DESC LIMIT 50").all(targetId);
          const safeReviews=reviews.map(review=>({...review,comment:containsPublicContactDetails(review.comment)?'Nhận xét đã được ẩn vì có thể chứa thông tin liên hệ.':review.comment,reviewerName:containsPublicContactDetails(review.reviewerName)?'Người dùng':review.reviewerName}));
          return json(res,200,{userId:targetId,reviewCount:summary.count,averageRating:summary.average||null,reviews:safeReviews},headers);
        }
        const reviewReportMatch=pathname.match(/^\/api\/my\/reviews\/(\d+)\/report$/);
        if(reviewReportMatch && req.method==='POST'){
          requireUser(user);const id=Number(reviewReportMatch[1]);const review=db.prepare('SELECT id,reviewer_id,reviewee_id FROM reputation_reviews WHERE id=? AND status=\'approved\'').get(id);
          if(!review)return json(res,404,{error:'Không tìm thấy đánh giá công khai.'},headers);
          if(user.id!==review.reviewee_id && user.id!==review.reviewer_id)return json(res,404,{error:'Không tìm thấy đánh giá công khai.'},headers);
          const payload=await parseBody(req);const reason=cleanString(payload.reason,100);const details=cleanString(payload.details,1000);if(reason.length<3)return json(res,400,{error:'Vui lòng nêu lý do báo cáo.'},headers);
          try{const result=db.prepare('INSERT INTO reputation_review_reports(review_id,reporter_id,reason,details) VALUES(?,?,?,?)').run(id,user.id,reason,details);return json(res,201,{ok:true,id:Number(result.lastInsertRowid),message:'Đã gửi báo cáo đánh giá.'},headers);}catch(error){if(String(error.message).includes('UNIQUE'))return json(res,409,{error:'Bạn đã báo cáo đánh giá này.'},headers);throw error;}
        }
        const conversationSafetyMatch=pathname.match(/^\/api\/my\/conversations\/(\d+)\/(block|report)$/);
        if(conversationSafetyMatch && req.method==='POST'){
          requireUser(user); const id=Number(conversationSafetyMatch[1]);
          const conversation=db.prepare('SELECT id,buyer_id,owner_id FROM conversations WHERE id=? AND (buyer_id=? OR owner_id=?)').get(id,user.id,user.id);
          if(!conversation)return json(res,404,{error:'Không tìm thấy cuộc trò chuyện.'},headers);
          const otherId=conversation.buyer_id===user.id?conversation.owner_id:conversation.buyer_id;
          if(conversationSafetyMatch[2]==='block'){
            db.prepare('INSERT OR IGNORE INTO conversation_blocks(blocker_id,blocked_user_id,conversation_id) VALUES(?,?,?)').run(user.id,otherId,id);
            db.prepare("UPDATE conversations SET status='closed',updated_at=CURRENT_TIMESTAMP WHERE (buyer_id=? AND owner_id=?) OR (buyer_id=? AND owner_id=?)").run(user.id,otherId,otherId,user.id);
            return json(res,200,{ok:true,message:'Đã chặn người dùng trong cuộc trò chuyện này. Hai bên không thể tiếp tục nhắn tin.'},headers);
          }
          if(!rateLimit(req,`conversation-report:${user.id}`,10,60*60*1000))return json(res,429,{error:'Bạn gửi báo cáo quá nhanh. Vui lòng thử lại sau.'},headers);
          const body=await parseBody(req);const reason=cleanString(body.reason,80);const details=cleanString(body.details,1000);const messageId=body.messageId==null?null:Number(body.messageId);
          if(reason.length<3)return json(res,400,{error:'Vui lòng nêu lý do báo cáo.'},headers);
          if(messageId!==null && (!Number.isSafeInteger(messageId)||!db.prepare('SELECT 1 FROM messages WHERE id=? AND conversation_id=?').get(messageId,id)))return json(res,400,{error:'Tin nhắn được báo cáo không hợp lệ.'},headers);
          try{const result=db.prepare('INSERT INTO conversation_reports(conversation_id,reporter_id,reported_user_id,message_id,reason,details) VALUES(?,?,?,?,?,?)').run(id,user.id,otherId,messageId,reason,details);return json(res,201,{ok:true,id:Number(result.lastInsertRowid),message:'Đã gửi báo cáo. Quản trị viên sẽ xem xét.'},headers);}
          catch(error){if(String(error.message).includes('UNIQUE')||String(error.message).includes('duplicate conversation report'))return json(res,409,{error:'Báo cáo tương tự đã được gửi trước đó.'},headers);throw error;}
        }
        if (req.method==='PATCH' && /^\/api\/my\/conversations\/\d+$/.test(pathname)) {
          requireUser(user);const id=Number(pathname.split('/').at(-1));
          const changed=db.prepare("UPDATE conversations SET status='closed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND (buyer_id=? OR owner_id=?) AND status='open'").run(id,user.id,user.id);
          if(!changed.changes)return json(res,404,{error:'Không tìm thấy cuộc trò chuyện đang mở.'},headers);
          return json(res,200,{ok:true,message:'Đã đóng cuộc trò chuyện.'},headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/favorites') {
          requireUser(user);
          const rows = db.prepare(`SELECT l.* FROM favorites f JOIN listings l ON l.id=f.listing_id WHERE f.user_id=? ORDER BY f.created_at DESC LIMIT 500`).all(user.id);
          return json(res, 200, { listings: rows.map(safeListing) }, headers);
        }
        const favoriteMatch = pathname.match(/^\/api\/listings\/(\d+)\/favorite$/);
        if (favoriteMatch && req.method === 'POST') {
          requireUser(user);
          const id = Number(favoriteMatch[1]);
          const listing = db.prepare(`SELECT id FROM listings WHERE id=? AND status='approved' AND (is_demo=1 OR EXISTS (SELECT 1 FROM country_policies cp WHERE cp.country_code=listings.country_code AND cp.enabled=1 AND cp.expires_at>=?))`).get(id,new Date().toISOString().slice(0,10));
          if (!listing) return json(res, 404, { error: 'Không tìm thấy tin đăng.' }, headers);
          db.prepare('INSERT OR IGNORE INTO favorites(user_id,listing_id) VALUES(?,?)').run(user.id,id);
          return json(res, 200, { ok:true, favorited:true }, headers);
        }
        if (favoriteMatch && req.method === 'DELETE') {
          requireUser(user);
          db.prepare('DELETE FROM favorites WHERE user_id=? AND listing_id=?').run(user.id,Number(favoriteMatch[1]));
          return json(res, 200, { ok:true, favorited:false }, headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/saved-searches') {
          requireUser(user);
          const rows = db.prepare('SELECT id,name,query_json AS queryJson,created_at AS createdAt FROM saved_searches WHERE user_id=? ORDER BY id DESC').all(user.id);
          return json(res, 200, { searches: rows.map(r=>({...r,query:JSON.parse(r.queryJson)})) }, headers);
        }
        if (req.method === 'POST' && pathname === '/api/my/saved-searches') {
          requireUser(user);
          if (!rateLimit(req, 'saved-search', 30, 60 * 60 * 1000)) return json(res,429,{error:'Bạn đã lưu quá nhiều bộ tìm kiếm. Vui lòng thử lại sau.'},headers);
          const body = await parseBody(req);
          const name = cleanString(body.name,80);
          const query = body.query && typeof body.query === 'object' && !Array.isArray(body.query) ? body.query : null;
          if (name.length < 2 || !query || Object.keys(query).length > 12) return json(res,400,{error:'Tên hoặc bộ lọc tìm kiếm không hợp lệ.'},headers);
          const result = db.prepare('INSERT INTO saved_searches(user_id,name,query_json) VALUES(?,?,?)').run(user.id,name,JSON.stringify(query));
          return json(res,201,{id:Number(result.lastInsertRowid),name,query},headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/promotions') {
          requireUser(user);
          const rows = db.prepare(`SELECT p.id,p.listing_id AS listingId,l.title AS listingTitle,p.plan_code AS planCode,p.duration_days AS durationDays,p.amount,p.currency,p.status,p.expires_at AS expiresAt,p.created_at AS createdAt FROM promotions p JOIN listings l ON l.id=p.listing_id WHERE p.user_id=? ORDER BY p.id DESC`).all(user.id);
          return json(res,200,{promotions:rows},headers);
        }
        if (req.method === 'POST' && pathname === '/api/my/promotions') {
          requireUser(user);
          if (!rateLimit(req, 'promotion', 10, 60 * 60 * 1000)) return json(res,429,{error:'Bạn đã gửi quá nhiều yêu cầu quảng bá. Vui lòng thử lại sau.'},headers);
          const body = await parseBody(req);
          const listingId = Number(body.listingId);
          const planCode = cleanString(body.planCode,20);
          const plans = { boost7:{days:7,amount:5}, boost14:{days:14,amount:9}, boost30:{days:30,amount:15} };
          const plan = plans[planCode];
          if (!Number.isSafeInteger(listingId) || listingId < 1 || !plan) return json(res,400,{error:'Tin đăng hoặc gói quảng bá không hợp lệ.'},headers);
          const listing = db.prepare("SELECT id FROM listings WHERE id=? AND user_id=? AND status='approved' AND is_demo=0").get(listingId,user.id);
          if (!listing) return json(res,404,{error:'Chỉ có thể quảng bá tin thật đã được duyệt và thuộc tài khoản của bạn.'},headers);
          // Serialize the pending-check + insert so separate app processes cannot race.
          db.exec('BEGIN IMMEDIATE');
          try {
            const pending = db.prepare("SELECT id FROM promotions WHERE listing_id=? AND status='pending_payment'").get(listingId);
            if (pending) { db.exec('ROLLBACK'); return json(res,409,{error:'Tin này đã có yêu cầu quảng bá đang chờ thanh toán/xác nhận.'},headers); }
            const result = db.prepare('INSERT INTO promotions(user_id,listing_id,plan_code,duration_days,amount,currency) VALUES(?,?,?,?,?,?)').run(user.id,listingId,planCode,plan.days,plan.amount,'USD');
            db.exec('COMMIT');
            return json(res,201,{ok:true,id:Number(result.lastInsertRowid),status:'pending_payment',message:'Đã tạo yêu cầu. Chưa có khoản tiền nào được thu; chờ hướng dẫn và xác nhận thanh toán.'},headers);
          } catch (error) {
            try { db.exec('ROLLBACK'); } catch {}
            throw error;
          }
        }
        if (req.method === 'GET' && pathname === '/api/my/listings') {
          requireUser(user);
          const rows = db.prepare('SELECT * FROM listings WHERE user_id=? ORDER BY created_at DESC,id DESC').all(user.id);
          return json(res, 200, { listings: rows.map(safeListing) }, headers);
        }
        if (req.method === 'POST' && pathname === '/api/listings') {
          requireUser(user);
          if (!rateLimit(req, 'listing-create', 10, 60 * 60 * 1000)) return json(res,429,{error:'Bạn đã gửi quá nhiều tin đăng. Vui lòng thử lại sau.'},headers);
          const body = await parseBody(req);
          const title = cleanString(body.title, 120);
          const description = cleanString(body.description, 3000);
          const type = cleanString(body.type, 30);
          const deal = cleanString(body.deal, 30);
          const price = Number(body.price);
          const currency = cleanString(body.currency, 3).toUpperCase();
          const countryCode = cleanString(body.countryCode, 2).toUpperCase();
          const countryName = cleanString(body.countryName, 80);
          const city = cleanString(body.city, 80);
          const area = cleanString(body.area, 100);
          const bedrooms = Number(body.bedrooms || 0);
          const areaSqm = Number(body.areaSqm || 0);
          const latitude = body.latitude === '' || body.latitude === null || body.latitude === undefined ? null : Number(body.latitude);
          const longitude = body.longitude === '' || body.longitude === null || body.longitude === undefined ? null : Number(body.longitude);
          const language = cleanString(body.originalLanguage || 'vi', 8).toLowerCase();
          if (containsPublicContactDetails(`${title}\n${description}`)) return json(res,400,{error:'Không đăng số điện thoại, email, đường dẫn website hoặc ID ứng dụng nhắn tin trong tiêu đề/mô tả công khai. Hãy chỉ chia sẻ thông tin liên hệ qua kênh an toàn khi tính năng liên hệ được hỗ trợ.',code:'PUBLIC_CONTACT_DETAILS_BLOCKED'},headers);
          if ((latitude === null) !== (longitude === null) || (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) || (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) return json(res,400,{error:'Tọa độ bản đồ không hợp lệ. Vĩ độ phải từ -90 đến 90 và kinh độ từ -180 đến 180.'},headers);
          if (title.length < 5 || description.length < 20 || !LISTING_TYPES.has(type) || !DEAL_TYPES.has(deal) || !Number.isFinite(price) || price <= 0 || !/^[A-Z]{3}$/.test(currency) || !/^[A-Z]{2}$/.test(countryCode) || countryName.length < 2 || city.length < 2 || !Number.isInteger(bedrooms) || bedrooms < 0 || bedrooms > 30 || !Number.isFinite(areaSqm) || areaSqm < 0 || areaSqm > 1000000) return json(res, 400, { error: 'Thông tin tin đăng chưa hợp lệ. Kiểm tra lại tiêu đề, mô tả, loại tin, giao dịch, giá và địa điểm.' }, headers);
          if (!enabledPolicy(countryCode)) return json(res, 403, { error: `Chưa mở đăng tin tại ${countryName}. Quốc gia chỉ được mở sau khi hoàn tất rà soát pháp lý và còn hiệu lực.`, code: 'COUNTRY_NOT_ENABLED' }, headers);
          const normalizedTitle = normalizeListingText(title);
          const normalizedCity = normalizeListingText(city);
          const duplicateCandidates = db.prepare(`SELECT id,title,price,currency,city FROM listings
            WHERE is_demo=0 AND country_code=? AND type=? AND deal=? AND currency=?
              AND status IN ('pending','approved','paused') AND created_at >= datetime('now','-180 days')
            ORDER BY id DESC LIMIT 300`).all(countryCode,type,deal,currency);
          const duplicate = duplicateCandidates.find(candidate => {
            if (normalizeListingText(candidate.title) !== normalizedTitle) return false;
            if (normalizeListingText(candidate.city) !== normalizedCity) return false;
            const oldPrice = Number(candidate.price);
            return oldPrice > 0 && Math.abs(price-oldPrice) / oldPrice <= 0.05;
          });
          const contentFlags = listingRiskFlags({ title, description });
          db.exec('BEGIN IMMEDIATE');
          try {
            const result = db.prepare(`INSERT INTO listings(user_id,title,description,type,deal,price,currency,country_code,country_name,city,area,bedrooms,area_sqm,original_language,status,is_demo)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',0)`).run(user.id,title,description,type,deal,price,currency,countryCode,countryName,city,area,bedrooms,areaSqm,language);
            const newListingId = Number(result.lastInsertRowid);
            if (latitude !== null && longitude !== null) db.prepare('UPDATE listings SET latitude=?,longitude=? WHERE id=?').run(latitude,longitude,newListingId);
            if (duplicate) db.prepare(`INSERT OR IGNORE INTO moderation_flags(listing_id,flag_type,details) VALUES(?,?,?)`)
              .run(newListingId,'possible_duplicate',`Có nội dung gần trùng tin #${duplicate.id} (${duplicate.title}); hệ thống so khớp tiêu đề, địa điểm, loại giao dịch và giá gần nhau.`);
            for (const flag of contentFlags) db.prepare(`INSERT OR IGNORE INTO moderation_flags(listing_id,flag_type,details) VALUES(?,?,?)`).run(newListingId,flag.type,flag.details);
            const listing = safeListing(db.prepare('SELECT * FROM listings WHERE id=?').get(newListingId));
            db.exec('COMMIT');
            const flagCount = (duplicate ? 1 : 0) + contentFlags.length;
            return json(res, 201, { listing, moderationFlagged: flagCount > 0, message: flagCount ? 'Tin đã gửi và đang chờ kiểm duyệt bổ sung do có dấu hiệu cần xác minh.' : 'Tin đã gửi và đang chờ kiểm duyệt.' }, headers);
          } catch (error) {
            try { db.exec('ROLLBACK'); } catch {}
            throw error;
          }
        }
        if (req.method === 'PATCH' && listingMatch) {
          requireUser(user);
          const id = Number(listingMatch[1]);
          const old = db.prepare('SELECT * FROM listings WHERE id=? AND user_id=?').get(id,user.id);
          if (!old) return json(res, 404, { error: 'Không tìm thấy tin của bạn.' }, headers);
          const body = await parseBody(req);
          const title = body.title === undefined ? old.title : cleanString(body.title,120);
          const description = body.description === undefined ? old.description : cleanString(body.description,3000);
          if (containsPublicContactDetails(`${title}\n${description}`)) return json(res,400,{error:'Không đăng số điện thoại, email, đường dẫn website hoặc ID ứng dụng nhắn tin trong tiêu đề/mô tả công khai. Hãy chỉ chia sẻ thông tin liên hệ qua kênh an toàn khi tính năng liên hệ được hỗ trợ.',code:'PUBLIC_CONTACT_DETAILS_BLOCKED'},headers);
          if (title.length < 5 || description.length < 20) return json(res, 400, { error: 'Tiêu đề tối thiểu 5 ký tự và mô tả tối thiểu 20 ký tự.' }, headers);
          db.prepare("UPDATE listings SET title=?,description=?,status='pending' WHERE id=?").run(title,description,id);
          return json(res, 200, { listing: safeListing(db.prepare('SELECT * FROM listings WHERE id=?').get(id)), message: 'Tin đã cập nhật và chuyển lại trạng thái chờ duyệt.' }, headers);
        }
        const listingBlockMatch = pathname.match(/^\/api\/listings\/(\d+)\/block-owner$/);
        if (req.method === 'POST' && listingBlockMatch) {
          requireUser(user);
          if (!rateLimit(req, `listing-block:${user.id}`, 20, 60 * 60 * 1000)) return json(res,429,{error:'Bạn thao tác quá nhanh. Vui lòng thử lại sau.'},headers);
          const listing=db.prepare("SELECT id,user_id FROM listings WHERE id=? AND status='approved' AND is_demo=0").get(Number(listingBlockMatch[1]));
          if(!listing) return json(res,404,{error:'Không tìm thấy tin đăng thật đã duyệt.'},headers);
          if(Number(listing.user_id)===Number(user.id)) return json(res,400,{error:'Bạn không thể chặn chính mình.'},headers);
          db.prepare('INSERT OR IGNORE INTO user_blocks(blocker_id,blocked_user_id) VALUES(?,?)').run(user.id,listing.user_id);
          return json(res,200,{ok:true,message:'Đã chặn người đăng. Các tin của tài khoản này sẽ được ẩn khỏi kết quả tìm kiếm của bạn.'},headers);
        }

        const reportMatch = pathname.match(/^\/api\/listings\/(\d+)\/report$/);
        if (req.method === 'POST' && reportMatch) {
          if (!rateLimit(req, 'report', 8)) return json(res, 429, { error: 'Bạn đã gửi quá nhiều báo cáo. Vui lòng chờ.' }, headers);
          const id = Number(reportMatch[1]);
          const listing = db.prepare("SELECT id FROM listings WHERE id=? AND status='approved'").get(id);
          if (!listing) return json(res, 404, { error: 'Không tìm thấy tin đăng.' }, headers);
          const body = await parseBody(req);
          const reason = cleanString(body.reason, 80);
          const details = cleanString(body.details, 1000);
          if (reason.length < 3) return json(res, 400, { error: 'Vui lòng chọn lý do báo cáo.' }, headers);
          if (user?.id) {
            const existingReport = db.prepare("SELECT id FROM reports WHERE listing_id=? AND user_id=? AND reason=? AND status='open' LIMIT 1").get(id,user.id,reason);
            if (existingReport) return json(res,409,{error:'Bạn đã gửi báo cáo cùng lý do cho tin này. Báo cáo đang được xem xét.'},headers);
          }
          db.prepare('INSERT INTO reports(listing_id,user_id,reason,details) VALUES(?,?,?,?)').run(id,user?.id || null,reason,details);
          return json(res, 201, { ok: true, message: 'Đã nhận báo cáo để xem xét.' }, headers);
        }

        if (req.method === 'GET' && pathname === '/api/my/verifications') {
          requireUser(user);
          const account = db.prepare('SELECT identity_verification_status,email_verified_at FROM users WHERE id=?').get(user.id);
          const rows = db.prepare(`SELECT v.id,v.listing_id AS listingId,l.title AS listingTitle,v.verification_type AS verificationType,v.document_type AS documentType,v.applicant_note AS applicantNote,CASE WHEN v.withdrawn_at<>'' THEN 'withdrawn' ELSE v.status END AS status,v.withdrawn_at AS withdrawnAt,v.admin_note AS adminNote,v.created_at AS createdAt,v.reviewed_at AS reviewedAt FROM verification_requests v LEFT JOIN listings l ON l.id=v.listing_id WHERE v.user_id=? ORDER BY v.id DESC LIMIT 100`).all(user.id);
          const ownListings = db.prepare('SELECT id,title,ownership_verification_status AS ownershipStatus,agent_authorization_status AS agentStatus FROM listings WHERE user_id=? AND is_demo=0 ORDER BY id DESC LIMIT 100').all(user.id);
          return json(res,200,{emailVerified:Boolean(account.email_verified_at),identityStatus:account.identity_verification_status,requests:rows,listings:ownListings},headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/verifications/access-log') {
          requireUser(user);
          const rows = db.prepare(`SELECT a.id,a.action AS action,a.created_at AS createdAt,v.id AS verificationRequestId,v.verification_type AS verificationType,u.email AS actorEmail FROM verification_access_logs a JOIN verification_requests v ON v.id=a.verification_request_id JOIN users u ON u.id=a.actor_user_id WHERE v.user_id=? ORDER BY a.id DESC LIMIT 100`).all(user.id);
          return json(res,200,{logs:rows},headers);
        }
        const ownVerificationMatch = pathname.match(/^\/api\/my\/verifications\/(\d+)$/);
        if (req.method === 'DELETE' && ownVerificationMatch) {
          requireUser(user);
          const id = Number(ownVerificationMatch[1]);
          const request = db.prepare("SELECT * FROM verification_requests WHERE id=? AND user_id=? AND status='pending' AND withdrawn_at=''").get(id,user.id);
          if (!request) return json(res,404,{error:'Không tìm thấy yêu cầu đang chờ xử lý của bạn.'},headers);
          db.exec('BEGIN IMMEDIATE');
          try {
            const withdrawn = db.prepare("UPDATE verification_requests SET withdrawn_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='pending' AND withdrawn_at=''").run(id,user.id);
            if (Number(withdrawn.changes)!==1) { db.exec('ROLLBACK'); return json(res,409,{error:'Yêu cầu vừa được xử lý. Vui lòng tải lại trạng thái.'},headers); }
            if (request.verification_type === 'identity') db.prepare("UPDATE users SET identity_verification_status='unverified' WHERE id=? AND identity_verification_status='pending'").run(user.id);
            if (request.verification_type === 'ownership') db.prepare("UPDATE listings SET ownership_verification_status='unverified' WHERE id=? AND user_id=? AND ownership_verification_status='pending'").run(request.listing_id,user.id);
            if (request.verification_type === 'agent_authorization') db.prepare("UPDATE listings SET agent_authorization_status='unverified' WHERE id=? AND user_id=? AND agent_authorization_status='pending'").run(request.listing_id,user.id);
            db.exec('COMMIT');
            return json(res,200,{ok:true,message:'Đã rút yêu cầu đang chờ. Lịch sử được giữ lại để đối chiếu; bạn có thể gửi yêu cầu mới.'},headers);
          } catch (error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
        }
        if (req.method === 'POST' && pathname === '/api/my/verifications') {
          requireUser(user);
          if (!rateLimit(req,'verification-request',5,60*60*1000)) return json(res,429,{error:'Bạn đã gửi quá nhiều yêu cầu xác minh. Hãy thử lại sau.'},headers);
          const account = db.prepare('SELECT email_verified_at FROM users WHERE id=?').get(user.id);
          if (!account?.email_verified_at) return json(res,403,{error:'Bạn cần xác minh email trước khi gửi yêu cầu xác minh hồ sơ.'},headers);
          const body = await parseBody(req);
          const type = cleanString(body.verificationType,32);
          const documentType = cleanString(body.documentType,40);
          const note = cleanString(body.note,500);
          const listingId = body.listingId === undefined || body.listingId === null || body.listingId === '' ? null : Number(body.listingId);
          const allowedDocs = { identity:['national_id','passport'], ownership:['land_certificate','property_title','lease_agreement'], agent_authorization:['authorization_letter','broker_license'] };
          if (!Object.hasOwn(allowedDocs,type) || !allowedDocs[type].includes(documentType)) return json(res,400,{error:'Loại xác minh hoặc loại giấy tờ không hợp lệ.'},headers);
          if (type === 'identity' && listingId !== null) return json(res,400,{error:'Yêu cầu xác minh danh tính không gắn với tin đăng.'},headers);
          if (type !== 'identity' && (!Number.isSafeInteger(listingId) || listingId < 1)) return json(res,400,{error:'Hãy chọn tin đăng cần xác minh quyền sở hữu hoặc quyền môi giới.'},headers);
          if (type !== 'identity') {
            const owned = db.prepare('SELECT id FROM listings WHERE id=? AND user_id=? AND is_demo=0').get(listingId,user.id);
            if (!owned) return json(res,404,{error:'Không tìm thấy tin thật thuộc tài khoản của bạn.'},headers);
          }
          try {
            db.exec('BEGIN IMMEDIATE');
            const result = db.prepare('INSERT INTO verification_requests(user_id,listing_id,verification_type,document_type,applicant_note) VALUES(?,?,?,?,?)').run(user.id,listingId,type,documentType,note);
            if (type === 'identity') db.prepare("UPDATE users SET identity_verification_status='pending' WHERE id=?").run(user.id);
            if (type === 'ownership') db.prepare("UPDATE listings SET ownership_verification_status='pending' WHERE id=?").run(listingId);
            if (type === 'agent_authorization') db.prepare("UPDATE listings SET agent_authorization_status='pending' WHERE id=?").run(listingId);
            db.exec('COMMIT');
            return json(res,201,{ok:true,id:Number(result.lastInsertRowid),status:'pending',message:'Đã nhận yêu cầu. Hồ sơ chỉ được xác minh sau khi quản trị viên kiểm tra bằng chứng phù hợp.'},headers);
          } catch (error) {
            try { db.exec('ROLLBACK'); } catch {}
            if (String(error.message).includes('UNIQUE')) return json(res,409,{error:'Bạn đã có yêu cầu cùng loại đang chờ xử lý.'},headers);
            throw error;
          }
        }

        if (req.method === 'GET' && pathname === '/api/my/privacy/retention') {
          requireUser(user);
          return json(res,200,{policyVersion:'0.6.5',accountDeletionCoolingOffDays:30,authTokens:'Xóa sau 30 ngày kể từ khi hết hạn hoặc sử dụng.',verificationAccessLogs:'Lưu tối đa 24 tháng; sau đó tự động dọn khi ứng dụng khởi động.',adminAndFinancialAudit:'Giữ lại khi còn cần cho an toàn, giải quyết tranh chấp và nghĩa vụ kế toán; rà soát định kỳ.',accountDeletion:'Sau 30 ngày, quản trị viên có thể hoàn tất yêu cầu bằng thao tác có 2FA. Tài khoản được ẩn danh; tin đăng được tạm dừng; hồ sơ xác minh và dữ liệu cá nhân phụ trợ được xóa. Dữ liệu giao dịch cần giữ được liên kết với tài khoản đã ẩn danh.',note:'Thời hạn này là chính sách vận hành mặc định của bản MVP, không thay thế tư vấn pháp lý tại từng quốc gia.'},headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/privacy/export') {
          requireUser(user);
          const profile = db.prepare('SELECT id,email,display_name AS displayName,role,email_verified_at AS emailVerifiedAt,identity_verification_status AS identityVerificationStatus,created_at AS createdAt FROM users WHERE id=?').get(user.id);
          const listings = db.prepare("SELECT id,title,description,type,deal,price,currency,country_code AS countryCode,country_name AS countryName,city,area,bedrooms,area_sqm AS areaSqm,status,created_at AS createdAt FROM listings WHERE user_id=? ORDER BY id").all(user.id);
          const favorites = db.prepare("SELECT f.created_at AS favoritedAt,l.id AS listingId,l.title,l.city,l.country_name AS countryName FROM favorites f JOIN listings l ON l.id=f.listing_id WHERE f.user_id=? ORDER BY f.created_at DESC").all(user.id);
          const savedSearches = db.prepare('SELECT id,name,query_json AS queryJson,created_at AS createdAt FROM saved_searches WHERE user_id=? ORDER BY id').all(user.id);
          const reports = db.prepare('SELECT id,listing_id AS listingId,reason,details,status,created_at AS createdAt FROM reports WHERE user_id=? ORDER BY id').all(user.id);
          const promotions = db.prepare('SELECT id,listing_id AS listingId,plan_code AS planCode,duration_days AS durationDays,amount,currency,status,expires_at AS expiresAt,created_at AS createdAt FROM promotions WHERE user_id=? ORDER BY id').all(user.id);
          const verifications = db.prepare("SELECT id,listing_id AS listingId,verification_type AS verificationType,document_type AS documentType,applicant_note AS applicantNote,status,admin_note AS adminNote,created_at AS createdAt,reviewed_at AS reviewedAt,withdrawn_at AS withdrawnAt FROM verification_requests WHERE user_id=? ORDER BY id").all(user.id);
          const conversations = db.prepare('SELECT id,listing_id AS listingId,status,created_at AS createdAt,updated_at AS updatedAt FROM conversations WHERE buyer_id=? OR owner_id=? ORDER BY id').all(user.id,user.id);
          const messages = db.prepare("SELECT m.id,m.conversation_id AS conversationId,m.body,m.created_at AS createdAt,CASE WHEN m.sender_id=? THEN 'me' ELSE 'other_participant' END AS sender FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.buyer_id=? OR c.owner_id=? ORDER BY m.id").all(user.id,user.id,user.id);
          const conversationReports=db.prepare('SELECT id,conversation_id AS conversationId,reason,details,status,created_at AS createdAt FROM conversation_reports WHERE reporter_id=? ORDER BY id').all(user.id);
          const conversationBlocks=db.prepare('SELECT conversation_id AS conversationId,created_at AS createdAt FROM conversation_blocks WHERE blocker_id=? ORDER BY id').all(user.id);
          const notifications=db.prepare('SELECT id,type,title,body,conversation_id AS conversationId,read_at AS readAt,created_at AS createdAt FROM notifications WHERE user_id=? ORDER BY id').all(user.id);
          const reputationReviews=db.prepare('SELECT id,conversation_id AS conversationId,reviewee_id AS revieweeId,rating,comment,status,created_at AS createdAt FROM reputation_reviews WHERE reviewer_id=? OR reviewee_id=? ORDER BY id').all(user.id,user.id);
          const reputationReviewReports=db.prepare('SELECT rr.id,rr.review_id AS reviewId,rr.reason,rr.details,rr.status,rr.created_at AS createdAt FROM reputation_review_reports rr WHERE rr.reporter_id=? OR EXISTS(SELECT 1 FROM reputation_reviews r WHERE r.id=rr.review_id AND (r.reviewer_id=? OR r.reviewee_id=?)) ORDER BY rr.id').all(user.id,user.id,user.id);
          const accessHistory = db.prepare("SELECT a.action,a.created_at AS createdAt,v.id AS verificationRequestId,v.verification_type AS verificationType FROM verification_access_logs a JOIN verification_requests v ON v.id=a.verification_request_id WHERE v.user_id=? ORDER BY a.id").all(user.id);
          return json(res,200,{exportedAt:new Date(clockNow()).toISOString(),format:'GLOBAL_HOME_PERSONAL_DATA_EXPORT_1',profile,listings,favorites,savedSearches,reports,promotions,verifications,conversations,messages,conversationReports,conversationBlocks,notifications,reputationReviews,reputationReviewReports,verificationAccessHistory:accessHistory,exclusions:['Mật khẩu và mã băm mật khẩu','Cookie và khóa phiên','Khóa bí mật 2FA','Mã xác minh và mã khôi phục']},headers);
        }
        if (req.method === 'GET' && pathname === '/api/my/privacy/deletion-request') {
          requireUser(user);
          const request = db.prepare("SELECT id,status,requested_at AS requestedAt,scheduled_for AS scheduledFor,completed_at AS completedAt FROM privacy_deletion_requests WHERE user_id=? ORDER BY id DESC LIMIT 1").get(user.id);
          return json(res,200,{request:request||null},headers);
        }
        if (req.method === 'POST' && pathname === '/api/my/privacy/deletion-request') {
          requireUser(user);
          if (user.role === 'admin') return json(res,403,{error:'Không thể tự yêu cầu xóa tài khoản quản trị. Hãy chuyển giao quyền quản trị an toàn trước.'},headers);
          if (!rateLimit(req,`privacy-delete:${user.id}`,3,60*60*1000)) return json(res,429,{error:'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.'},headers);
          const body = await parseBody(req);
          const password = typeof body.password === 'string' ? body.password : '';
          if (password.length < 12 || password.length > 128) return json(res,400,{error:'Cần nhập lại mật khẩu hiện tại để xác nhận.'},headers);
          const account = db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id);
          if (!account || !passwordMatches(password,account.password_hash)) return json(res,401,{error:'Mật khẩu hiện tại không đúng.'},headers);
          const scheduledFor = new Date(clockNow()+30*24*60*60*1000).toISOString();
          try {
            const result = db.prepare("INSERT INTO privacy_deletion_requests(user_id,scheduled_for) VALUES(?,?)").run(user.id,scheduledFor);
            return json(res,201,{ok:true,id:Number(result.lastInsertRowid),scheduledFor,message:'Đã ghi nhận yêu cầu. Tài khoản chưa bị xóa ngay; bạn có 30 ngày để hủy yêu cầu. Sau thời hạn, quản trị viên phải xác nhận hoàn tất bằng 2FA.'},headers);
          } catch(error) {
            if (String(error.message).includes('UNIQUE')) return json(res,409,{error:'Bạn đã có một yêu cầu xóa tài khoản đang chờ.'},headers);
            throw error;
          }
        }
        if (req.method === 'DELETE' && pathname === '/api/my/privacy/deletion-request') {
          requireUser(user);
          const changed = db.prepare("UPDATE privacy_deletion_requests SET status='cancelled' WHERE user_id=? AND status='pending'").run(user.id);
          if (!changed.changes) return json(res,404,{error:'Không có yêu cầu xóa tài khoản đang chờ để hủy.'},headers);
          return json(res,200,{ok:true,message:'Đã hủy yêu cầu xóa tài khoản. Tài khoản và dữ liệu của bạn vẫn được giữ nguyên.'},headers);
        }

        if (pathname.startsWith('/api/admin/')) {
          requireAdmin(user);
          if (isProduction) {
            const factor = db.prepare('SELECT admin_totp_enabled FROM users WHERE id=?').get(user.id);
            if (!factor?.admin_totp_enabled) throw Object.assign(new Error('Quản trị viên phải bật xác thực hai lớp trước khi sử dụng bảng quản trị.'), { status: 403, code: 'ADMIN_2FA_REQUIRED' });
          }
        }
        if(req.method==='GET' && pathname==='/api/admin/reviews'){
          const status=url.searchParams.get('status')||'pending';if(!['pending','approved','hidden'].includes(status))return json(res,400,{error:'Trạng thái đánh giá không hợp lệ.'},headers);
          const reviews=db.prepare(`SELECT r.id,r.conversation_id AS conversationId,r.reviewer_id AS reviewerId,ru.email AS reviewerEmail,r.reviewee_id AS revieweeId,eu.email AS revieweeEmail,r.rating,r.comment,r.status,r.created_at AS createdAt FROM reputation_reviews r JOIN users ru ON ru.id=r.reviewer_id JOIN users eu ON eu.id=r.reviewee_id WHERE r.status=? ORDER BY r.id ASC LIMIT 300`).all(status);return json(res,200,{reviews},headers);
        }
        const adminReviewMatch=pathname.match(/^\/api\/admin\/reviews\/(\d+)$/);
        if(adminReviewMatch && req.method==='PATCH'){
          const payload=await parseBody(req);const status=payload.status;if(!['approved','hidden'].includes(status))return json(res,400,{error:'Chỉ được duyệt hoặc ẩn đánh giá.'},headers);
          const id=Number(adminReviewMatch[1]);const changed=db.prepare("UPDATE reputation_reviews SET status=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(status,id);if(!changed.changes)return json(res,404,{error:'Không tìm thấy đánh giá đang chờ.'},headers);
          recordAdminAction(user,`reputation_review_${status}`,'reputation_review',id,'Manual review moderation');return json(res,200,{ok:true,status},headers);
        }
        if(req.method==='GET' && pathname==='/api/admin/review-reports'){
          const reports=db.prepare(`SELECT rr.id,rr.review_id AS reviewId,rr.reason,rr.details,rr.status,rr.created_at AS createdAt,ru.email AS reporterEmail,r.rating,r.comment,r.reviewee_id AS revieweeId,eu.email AS revieweeEmail FROM reputation_review_reports rr JOIN users ru ON ru.id=rr.reporter_id JOIN reputation_reviews r ON r.id=rr.review_id JOIN users eu ON eu.id=r.reviewee_id WHERE rr.status='open' ORDER BY rr.id ASC LIMIT 300`).all();return json(res,200,{reports},headers);
        }
        const adminReviewReportMatch=pathname.match(/^\/api\/admin\/review-reports\/(\d+)$/);
        if(adminReviewReportMatch && req.method==='PATCH'){
          const payload=await parseBody(req);const status=payload.status;if(!['reviewed','dismissed'].includes(status))return json(res,400,{error:'Trạng thái báo cáo không hợp lệ.'},headers);
          const id=Number(adminReviewReportMatch[1]);const changed=db.prepare("UPDATE reputation_review_reports SET status=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='open'").run(status,id);if(!changed.changes)return json(res,404,{error:'Không tìm thấy báo cáo đang mở.'},headers);
          recordAdminAction(user,`reputation_review_report_${status}`,'reputation_review_report',id,'Manual report review');return json(res,200,{ok:true,status},headers);
        }
        if (req.method === 'GET' && pathname === '/api/admin/privacy/deletions') {
          const rows = db.prepare("SELECT d.id,d.user_id AS userId,u.email AS userEmail,u.display_name AS displayName,d.requested_at AS requestedAt,d.scheduled_for AS scheduledFor,d.status FROM privacy_deletion_requests d JOIN users u ON u.id=d.user_id WHERE d.status='pending' ORDER BY d.scheduled_for ASC LIMIT 200").all();
          return json(res,200,{requests:rows},headers);
        }
        const privacyDeletionMatch = pathname.match(/^\/api\/admin\/privacy\/deletions\/(\d+)\/process$/);
        if (req.method === 'POST' && privacyDeletionMatch) {
          if (!rateLimit(req,`privacy-delete-review:${user.id}`,10,15*60*1000)) return json(res,429,{error:'Quá nhiều thao tác. Vui lòng chờ.'},headers);
          const body = await parseBody(req);
          const id = Number(privacyDeletionMatch[1]);
          const adminFactor = db.prepare('SELECT admin_totp_enabled,admin_totp_secret_enc,admin_totp_last_step FROM users WHERE id=?').get(user.id);
          if (!adminFactor?.admin_totp_enabled) return json(res,403,{error:'Cần bật 2FA cho quản trị viên trước khi xử lý yêu cầu xóa dữ liệu.'},headers);
          let adminSecret=''; try { adminSecret=decryptTotpSecret(adminFactor.admin_totp_secret_enc,totpEncryptionKey); } catch { return json(res,503,{error:'Không thể xác thực 2FA. Kiểm tra SESSION_SECRET.'},headers); }
          const freshStep=matchingFreshTotpStep(adminSecret,body.totpCode,adminFactor.admin_totp_last_step,clockNow());
          if (freshStep===null) return json(res,401,{error:'Mã 2FA không đúng, hết hạn hoặc đã dùng.'},headers);
          db.exec('BEGIN IMMEDIATE');
          try {
            const deletion=db.prepare("SELECT * FROM privacy_deletion_requests WHERE id=? AND status='pending'").get(id);
            if (!deletion) { db.exec('ROLLBACK'); return json(res,404,{error:'Không tìm thấy yêu cầu xóa đang chờ.'},headers); }
            if (deletion.scheduled_for > new Date(clockNow()).toISOString()) { db.exec('ROLLBACK'); return json(res,409,{error:'Chưa hết thời gian chờ 30 ngày. Chưa thể hoàn tất xóa.'},headers); }
            const consumed=db.prepare('UPDATE users SET admin_totp_last_step=? WHERE id=? AND admin_totp_last_step<?').run(freshStep,user.id,freshStep);
            if (Number(consumed.changes)!==1) { db.exec('ROLLBACK'); return json(res,409,{error:'Mã 2FA vừa được sử dụng. Hãy chờ mã mới.'},headers); }
            const target = db.prepare('SELECT id FROM users WHERE id=?').get(deletion.user_id);
            if (!target) { db.exec('ROLLBACK'); return json(res,404,{error:'Tài khoản liên quan không còn tồn tại.'},headers); }
            db.prepare("UPDATE listings SET user_id=NULL,title='Tin đã được gỡ theo yêu cầu xóa tài khoản',description='',price=0,currency='USD',country_code='XX',country_name='N/A',city='',area='',bedrooms=0,area_sqm=0,status='paused',ownership_verification_status='unverified',agent_authorization_status='unverified' WHERE user_id=? AND is_demo=0").run(deletion.user_id);
            db.prepare("UPDATE reports SET user_id=NULL,details='' WHERE user_id=?").run(deletion.user_id);
            db.prepare("UPDATE messages SET body='[Tin nhắn đã được ẩn danh theo yêu cầu xóa tài khoản]' WHERE sender_id=?").run(deletion.user_id);
            db.prepare('DELETE FROM conversations WHERE buyer_id=? OR owner_id=?').run(deletion.user_id,deletion.user_id);
            db.prepare('DELETE FROM favorites WHERE user_id=?').run(deletion.user_id);
            db.prepare('DELETE FROM saved_searches WHERE user_id=?').run(deletion.user_id);
            db.prepare('DELETE FROM auth_email_tokens WHERE user_id=?').run(deletion.user_id);
            db.prepare('DELETE FROM verification_access_logs WHERE actor_user_id=? OR verification_request_id IN (SELECT id FROM verification_requests WHERE user_id=?)').run(deletion.user_id,deletion.user_id);
            db.prepare('DELETE FROM verification_requests WHERE user_id=?').run(deletion.user_id);
            const anonymizedEmail=`deleted-user-${deletion.user_id}-${randomBytes(8).toString('hex')}@example.invalid`;
            db.prepare("UPDATE users SET email=?,display_name='Tài khoản đã xóa',password_hash=?,role='user',session_version=session_version+1,admin_totp_secret_enc='',admin_totp_pending_enc='',admin_totp_enabled=0,admin_totp_recovery_hashes='[]',admin_totp_last_step=-1,email_verified_at='',identity_verification_status='unverified' WHERE id=?").run(anonymizedEmail,passwordHash(randomBytes(48).toString('hex')),deletion.user_id);
            db.prepare("UPDATE privacy_deletion_requests SET status='completed',completed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(id);
            recordAdminAction(user,'privacy_deletion_completed','privacy_deletion_request',id,'Account anonymized; personal profile and verification data removed; listings paused; financial records retained against anonymized account.');
            db.exec('COMMIT');
            return json(res,200,{ok:true,message:'Đã ẩn danh tài khoản, thu hồi phiên đăng nhập, xóa dữ liệu cá nhân phụ trợ và tạm dừng tin đăng. Bản ghi giao dịch cần lưu được giữ với tài khoản đã ẩn danh.'},headers);
          } catch(error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
        }
        if (req.method === 'GET' && pathname === '/api/admin/verifications') {
          const status = cleanString(url.searchParams.get('status') || 'pending',20);
          if (!['pending','approved','rejected','more_info'].includes(status)) return json(res,400,{error:'Trạng thái xác minh không hợp lệ.'},headers);
          const rows = db.prepare(`SELECT v.id,v.user_id AS userId,u.email AS userEmail,u.display_name AS displayName,v.listing_id AS listingId,l.title AS listingTitle,v.verification_type AS verificationType,v.document_type AS documentType,v.applicant_note AS applicantNote,v.status,v.admin_note AS adminNote,v.created_at AS createdAt FROM verification_requests v JOIN users u ON u.id=v.user_id LEFT JOIN listings l ON l.id=v.listing_id WHERE v.status=? AND v.withdrawn_at='' ORDER BY v.created_at ASC,v.id ASC LIMIT 300`).all(status);
          const accessLog = db.prepare("INSERT INTO verification_access_logs(verification_request_id,actor_user_id,action) VALUES(?,?,'admin_viewed')");
          for (const row of rows) accessLog.run(row.id,user.id);
          return json(res,200,{requests:rows},headers);
        }
        const verificationReviewMatch = pathname.match(/^\/api\/admin\/verifications\/(\d+)$/);
        if (req.method === 'PATCH' && verificationReviewMatch) {
          if (!rateLimit(req, `verification-review:${user.id}`, 10, 15 * 60 * 1000)) return json(res,429,{error:'Quá nhiều thao tác kiểm duyệt. Vui lòng chờ 15 phút.'},headers);
          const body = await parseBody(req);
          const status = cleanString(body.status,20);
          const adminNote = cleanString(body.adminNote,500);
          if (!['approved','rejected','more_info'].includes(status)) return json(res,400,{error:'Quyết định xác minh không hợp lệ.'},headers);
          if (adminNote.length < 10) return json(res,400,{error:'Vui lòng ghi lý do hoặc bằng chứng đã kiểm tra (tối thiểu 10 ký tự).'},headers);
          const id = Number(verificationReviewMatch[1]);
          const request = db.prepare("SELECT * FROM verification_requests WHERE id=? AND status='pending' AND withdrawn_at=''").get(id);
          if (!request) return json(res,404,{error:'Không tìm thấy yêu cầu đang chờ xử lý.'},headers);
          const adminFactor = db.prepare('SELECT admin_totp_enabled,admin_totp_secret_enc,admin_totp_last_step FROM users WHERE id=?').get(user.id);
          if (!adminFactor?.admin_totp_enabled) return json(res,403,{error:'Cần bật xác thực hai lớp (2FA) cho tài khoản quản trị trước khi xử lý hồ sơ xác minh.'},headers);
          let adminSecret = ''; try { adminSecret = decryptTotpSecret(adminFactor.admin_totp_secret_enc,totpEncryptionKey); } catch { return json(res,503,{error:'Không thể xác thực lớp bảo vệ quản trị. Kiểm tra SESSION_SECRET.'},headers); }
          const freshStep = matchingFreshTotpStep(adminSecret,body.totpCode,adminFactor.admin_totp_last_step,clockNow());
          if (freshStep === null) return json(res,401,{error:'Mã 2FA không đúng, đã hết hạn hoặc đã được sử dụng. Hãy nhập mã mới.'},headers);
          db.exec('BEGIN IMMEDIATE');
          try {
            const consumeFactor = db.prepare('UPDATE users SET admin_totp_last_step=? WHERE id=? AND admin_totp_last_step<?').run(freshStep,user.id,freshStep);
            if (Number(consumeFactor.changes)!==1) { db.exec('ROLLBACK'); return json(res,409,{error:'Mã 2FA vừa được sử dụng ở thao tác khác. Hãy chờ mã mới.'},headers); }
            const updated = db.prepare("UPDATE verification_requests SET status=?,admin_note=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending' AND withdrawn_at=''").run(status,adminNote,user.id,id);
            if (Number(updated.changes)!==1) { db.exec('ROLLBACK'); return json(res,409,{error:'Yêu cầu vừa được xử lý bởi quản trị viên khác.'},headers); }
            const resulting = status === 'approved' ? 'verified' : status === 'rejected' ? 'rejected' : 'pending';
            if (request.verification_type === 'identity') db.prepare('UPDATE users SET identity_verification_status=? WHERE id=?').run(resulting,request.user_id);
            if (request.verification_type === 'ownership') db.prepare('UPDATE listings SET ownership_verification_status=? WHERE id=?').run(resulting,request.listing_id);
            if (request.verification_type === 'agent_authorization') db.prepare('UPDATE listings SET agent_authorization_status=? WHERE id=?').run(resulting,request.listing_id);
            recordAdminAction(user,`verification_${status}`,'verification_request',id,`${request.verification_type}; listing=${request.listing_id||'none'}; ${adminNote}`);
            db.exec('COMMIT');
            return json(res,200,{ok:true,status},headers);
          } catch (error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
        }
        if (req.method === 'GET' && pathname === '/api/admin/audit') {
          const requestedLimit = Number(url.searchParams.get('limit') || 100);
          if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 200) return json(res,400,{error:'Giới hạn phải từ 1 đến 200.'},headers);
          const rows = db.prepare(`SELECT a.id,a.action,a.entity_type AS entityType,a.entity_id AS entityId,a.details,a.created_at AS createdAt,u.email AS adminEmail FROM admin_audit_logs a LEFT JOIN users u ON u.id=a.admin_user_id ORDER BY a.id DESC LIMIT ?`).all(requestedLimit);
          return json(res,200,{logs:rows},headers);
        }
        if (req.method === 'GET' && pathname === '/api/admin/promotions') {
          const rows = db.prepare(`SELECT p.id,p.listing_id AS listingId,l.title AS listingTitle,u.email AS userEmail,p.plan_code AS planCode,p.duration_days AS durationDays,p.amount,p.currency,p.status,p.expires_at AS expiresAt,p.created_at AS createdAt FROM promotions p JOIN listings l ON l.id=p.listing_id JOIN users u ON u.id=p.user_id ORDER BY CASE p.status WHEN 'pending_payment' THEN 0 ELSE 1 END,p.id DESC LIMIT 300`).all();
          return json(res,200,{promotions:rows},headers);
        }
        const promotionAdminMatch = pathname.match(/^\/api\/admin\/promotions\/(\d+)$/);
        if (req.method === 'PATCH' && promotionAdminMatch) {
          const body = await parseBody(req);
          const status = cleanString(body.status,20);
          if (!['paid','cancelled'].includes(status)) return json(res,400,{error:'Trạng thái yêu cầu không hợp lệ.'},headers);
          const promotion = db.prepare('SELECT id,duration_days,status FROM promotions WHERE id=?').get(Number(promotionAdminMatch[1]));
          if (!promotion) return json(res,404,{error:'Không tìm thấy yêu cầu quảng bá.'},headers);
          if (promotion.status !== 'pending_payment') return json(res,409,{error:'Yêu cầu này đã được xử lý.'},headers);
          const expiresAt = status === 'paid' ? new Date(Date.now()+promotion.duration_days*86400000).toISOString().slice(0,10) : '';
          // Conditional update prevents two administrators from processing the same order concurrently.
          const update = db.prepare("UPDATE promotions SET status=?,expires_at=? WHERE id=? AND status='pending_payment'").run(status,expiresAt,promotion.id);
          if (Number(update.changes) !== 1) return json(res,409,{error:'Yêu cầu vừa được xử lý bởi quản trị viên khác.'},headers);
          recordAdminAction(user, `promotion_${status}`, 'promotion', promotion.id, `status=${status}`);
          return json(res,200,{ok:true,status,expiresAt},headers);
        }
        if (req.method === 'GET' && pathname === '/api/admin/moderation-flags') {
          const rows = db.prepare(`SELECT f.id,f.listing_id AS listingId,l.title AS listingTitle,f.flag_type AS flagType,f.details,f.status,f.created_at AS createdAt
            FROM moderation_flags f JOIN listings l ON l.id=f.listing_id WHERE f.status='open' ORDER BY f.created_at ASC,f.id ASC LIMIT 300`).all();
          return json(res,200,{flags:rows},headers);
        }
        const moderationFlagMatch = pathname.match(/^\/api\/admin\/moderation-flags\/(\d+)$/);
        if (req.method === 'PATCH' && moderationFlagMatch) {
          const body = await parseBody(req);
          const status = cleanString(body.status,20);
          if (!['reviewed','dismissed'].includes(status)) return json(res,400,{error:'Trạng thái cờ kiểm duyệt không hợp lệ.'},headers);
          const flagId = Number(moderationFlagMatch[1]);
          const result = db.prepare("UPDATE moderation_flags SET status=? WHERE id=? AND status='open'").run(status,flagId);
          if (!result.changes) return json(res,404,{error:'Không tìm thấy cờ kiểm duyệt đang mở.'},headers);
          recordAdminAction(user,`moderation_flag_${status}`,'moderation_flag',flagId,`status=${status}`);
          return json(res,200,{ok:true,status},headers);
        }
        if (req.method === 'GET' && pathname === '/api/admin/stats') {
          const listings = db.prepare(`SELECT status,COUNT(*) AS count FROM listings WHERE is_demo=0 GROUP BY status`).all();
          const users = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
          const reports = db.prepare(`SELECT COUNT(*) AS count FROM reports WHERE status='open'`).get().count;
          const countries = db.prepare(`SELECT COUNT(*) AS count FROM country_policies WHERE enabled=1 AND expires_at>=?`).get(new Date().toISOString().slice(0,10)).count;
          return json(res,200,{users,openReports:reports,enabledCountries:countries,listings:Object.fromEntries(listings.map(x=>[x.status,x.count]))},headers);
        }
        if (req.method === 'GET' && pathname === '/api/admin/listings') {
          const status = cleanString(url.searchParams.get('status') || 'pending',20);
          if (!LISTING_STATUSES.has(status)) return json(res, 400, { error: 'Trạng thái không hợp lệ.' }, headers);
          const rows = db.prepare('SELECT * FROM listings WHERE status=? ORDER BY created_at ASC,id ASC LIMIT 200').all(status);
          return json(res, 200, { listings: rows.map(safeListing) }, headers);
        }
        const moderateMatch = pathname.match(/^\/api\/admin\/listings\/(\d+)$/);
        if (req.method === 'PATCH' && moderateMatch) {
          const body = await parseBody(req);
          const status = cleanString(body.status,20);
          if (!['approved','rejected','paused'].includes(status)) return json(res, 400, { error: 'Trạng thái kiểm duyệt không hợp lệ.' }, headers);
          const result = db.prepare("UPDATE listings SET status=? WHERE id=? AND is_demo=0").run(status,Number(moderateMatch[1]));
          if (!result.changes) return json(res, 404, { error: 'Không tìm thấy tin cần kiểm duyệt.' }, headers);
          recordAdminAction(user, `listing_${status}`, 'listing', Number(moderateMatch[1]), `status=${status}`);
          return json(res, 200, { ok: true, status }, headers);
        }
        if (req.method === 'GET' && pathname === '/api/admin/countries') {
          const rows = db.prepare('SELECT * FROM country_policies ORDER BY country_name').all();
          return json(res, 200, { countries: rows.map(r => ({ countryCode:r.country_code,countryName:r.country_name,enabled:Boolean(r.enabled),reviewer:r.reviewer,sourceUrl:r.source_url,reviewedAt:r.reviewed_at,expiresAt:r.expires_at,policyVersion:r.policy_version,note:r.note })) }, headers);
        }
        if (req.method === 'POST' && pathname === '/api/admin/countries') {
          const body = await parseBody(req);
          const code = cleanString(body.countryCode,2).toUpperCase();
          const name = cleanString(body.countryName,80);
          const enabled = body.enabled === true;
          const reviewer = cleanString(body.reviewer,120);
          const sourceUrl = cleanString(body.sourceUrl,500);
          const reviewedAt = cleanString(body.reviewedAt,10);
          const expiresAt = cleanString(body.expiresAt,10);
          const policyVersion = cleanString(body.policyVersion,40);
          const note = cleanString(body.note,1000);
          if (!/^[A-Z]{2}$/.test(code) || name.length < 2) return json(res, 400, { error: 'Mã quốc gia hoặc tên quốc gia không hợp lệ.' }, headers);
          if (enabled && (!reviewer || !/^https:\/\//i.test(sourceUrl) || !validISODate(reviewedAt) || reviewedAt > new Date().toISOString().slice(0,10) || !validISODate(expiresAt) || expiresAt < new Date().toISOString().slice(0,10) || !policyVersion)) return json(res, 400, { error: 'Muốn mở quốc gia, phải nhập người rà soát, URL nguồn HTTPS, ngày rà soát, ngày hết hạn còn hiệu lực và phiên bản chính sách.' }, headers);
          db.prepare(`INSERT INTO country_policies(country_code,country_name,enabled,reviewer,source_url,reviewed_at,expires_at,policy_version,note,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
            ON CONFLICT(country_code) DO UPDATE SET country_name=excluded.country_name,enabled=excluded.enabled,reviewer=excluded.reviewer,source_url=excluded.source_url,reviewed_at=excluded.reviewed_at,expires_at=excluded.expires_at,policy_version=excluded.policy_version,note=excluded.note,updated_at=CURRENT_TIMESTAMP`)
            .run(code,name,enabled?1:0,reviewer,sourceUrl,reviewedAt,expiresAt,policyVersion,note);
          recordAdminAction(user, enabled ? 'country_enabled' : 'country_disabled', 'country', null, `${code}: ${name}; policy=${policyVersion || 'none'}`);
          return json(res, 200, { ok: true, enabled }, headers);
        }
        if(req.method==='GET' && pathname==='/api/admin/conversation-reports'){
          const rows=db.prepare(`SELECT r.id,r.conversation_id AS conversationId,r.reporter_id AS reporterId,ru.email AS reporterEmail,r.reported_user_id AS reportedUserId,bu.email AS reportedEmail,r.message_id AS messageId,r.reason,r.details,r.status,r.created_at AS createdAt,m.body AS messageBody,l.title AS listingTitle FROM conversation_reports r JOIN users ru ON ru.id=r.reporter_id JOIN users bu ON bu.id=r.reported_user_id JOIN conversations c ON c.id=r.conversation_id JOIN listings l ON l.id=c.listing_id LEFT JOIN messages m ON m.id=r.message_id WHERE r.status='open' ORDER BY r.created_at ASC LIMIT 200`).all();
          return json(res,200,{reports:rows},headers);
        }
        const conversationReportAdminMatch=pathname.match(/^\/api\/admin\/conversation-reports\/(\d+)$/);
        if(conversationReportAdminMatch && req.method==='PATCH'){
          const body=await parseBody(req);const status=cleanString(body.status,20);
          if(!['reviewed','dismissed'].includes(status))return json(res,400,{error:'Trạng thái xử lý báo cáo không hợp lệ.'},headers);
          const result=db.prepare("UPDATE conversation_reports SET status=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='open'").run(status,Number(conversationReportAdminMatch[1]));
          if(!result.changes)return json(res,404,{error:'Không tìm thấy báo cáo hội thoại đang mở.'},headers);
          recordAdminAction(user,`conversation_report_${status}`,'conversation_report',Number(conversationReportAdminMatch[1]),'');
          return json(res,200,{ok:true,message:'Đã cập nhật trạng thái báo cáo.'},headers);
        }
        if (req.method === 'GET' && pathname === '/api/admin/reports') {
          const rows = db.prepare(`SELECT r.*,l.title AS listing_title FROM reports r JOIN listings l ON l.id=r.listing_id WHERE r.status='open' ORDER BY r.created_at ASC LIMIT 200`).all();
          return json(res, 200, { reports: rows.map(r => ({ id:r.id,listingId:r.listing_id,listingTitle:r.listing_title,reason:r.reason,details:r.details,createdAt:r.created_at })) }, headers);
        }
        const reportAdminMatch = pathname.match(/^\/api\/admin\/reports\/(\d+)$/);
        if (req.method === 'PATCH' && reportAdminMatch) {
          const body = await parseBody(req);
          const status = cleanString(body.status,20);
          if (!['reviewed','dismissed'].includes(status)) return json(res, 400, { error: 'Trạng thái báo cáo không hợp lệ.' }, headers);
          const result = db.prepare("UPDATE reports SET status=? WHERE id=? AND status='open'").run(status,Number(reportAdminMatch[1]));
          if (!result.changes) return json(res, 404, { error: 'Không tìm thấy báo cáo đang mở.' }, headers);
          recordAdminAction(user, `report_${status}`, 'report', Number(reportAdminMatch[1]), `status=${status}`);
          return json(res, 200, { ok: true }, headers);
        }
        return json(res, 404, { error: 'API route not found' }, headers);
      } catch (error) {
        return json(res, error.status || 500, { error: error.status ? error.message : 'Lỗi máy chủ. Vui lòng thử lại.', ...(error.code ? { code:error.code } : {}) }, headers);
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' }, headers);
    const uploadedImage = pathname.match(/^\/uploads\/([a-f0-9]{32}\.(?:jpg|png|webp))$/);
    if (uploadedImage) {
      try { const data = await readFile(path.join(uploadDir,uploadedImage[1])); const ext = path.extname(uploadedImage[1]); const type = ext==='.jpg'?'image/jpeg':ext==='.png'?'image/png':'image/webp'; res.writeHead(200,{...headers,'Content-Type':type,'Cache-Control':'public, max-age=31536000, immutable'}); if(req.method==='HEAD')return res.end(); return res.end(data); }
      catch { return json(res,404,{error:'Image not found'},headers); }
    }
    const requested = pathname === '/' ? '/index.html' : pathname;
    const resolved = path.resolve(PUBLIC_DIR, `.${requested}`);
    if (!resolved.startsWith(PUBLIC_DIR + path.sep)) return json(res, 403, { error: 'Forbidden' }, headers);
    try {
      const data = await readFile(resolved);
      const ext = path.extname(resolved);
      const types = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp' };
      res.writeHead(200, { ...headers, 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' });
      if (req.method === 'HEAD') return res.end();
      return res.end(data);
    } catch {
      return json(res, 404, { error: 'Not found' }, headers);
    }
  }
  const server = http.createServer((req,res) => { handler(req,res).catch(() => { if (!res.headersSent) json(res,500,{error:'Lỗi máy chủ.'}); else res.destroy(); }); });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  return { server, db };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server } = createApp();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => console.log(`GLOBAL HOME MVP listening on port ${port}`));
}