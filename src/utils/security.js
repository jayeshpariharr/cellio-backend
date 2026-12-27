import crypto from 'node:crypto';

const DEV_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

export function getJwtSecret() {
  return process.env.CELLIO_JWT_SECRET || DEV_EPHEMERAL_SECRET;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, hex] = storedHash.split(':');
  const actual = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function b64urlEncode(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function b64urlDecode(str) {
  return JSON.parse(Buffer.from(str, 'base64url').toString('utf8'));
}

export function signToken(payload, ttlSeconds = 8 * 3600) {
  const header = b64urlEncode({ alg: 'HS256', typ: 'JWT' });
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = b64urlEncode({ ...payload, exp });
  const sig = crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = b64urlDecode(body);
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Blocks phone numbers, emails, WhatsApp/Telegram handles, or "call me" bypass phrases.
 * Intentionally allows pure 15-digit IMEIs inside designated IMEI fields.
 */
export function hasContactLeak(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  if (/@[a-z0-9.-]+\.[a-z]{2,}/i.test(s)) return true;
  if (/\b(whatsapp|telegram|insta|call\s+me|dm\s+me|contact\s+me|msg\s+me)\b/i.test(s)) return true;
  // Detect Indian 10-digit mobile numbers (even spaced or dashed), ignoring standalone 15-digit IMEIs
  const digits = s.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return true;
  if (/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/.test(s)) return true;
  return false;
}

export function projectPublicB2CListing(listing, business, product) {
  return {
    id: listing.id,
    businessId: listing.businessId,
    sellerDisplayLabel: business ? `Partner • ${listing.localityId.toUpperCase()}` : 'Local Partner',
    productId: listing.productId,
    title: listing.title,
    brand: product ? product.brand : '',
    category: product ? product.category : 'Smartphone',
    variantLabel: listing.variantLabel,
    conditionGrade: listing.conditionGrade,
    publicPricePaise: listing.publicPricePaise,
    availableQty: listing.availableQty,
    localityId: listing.localityId,
    moderationStatus: listing.moderationStatus,
    referenceImageUrl: product ? product.referenceImageUrl : null,
  };
}
