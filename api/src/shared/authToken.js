const crypto = require('crypto');

const COOKIE_NAME = 'georisk_session';

function secret() {
  return String(process.env.AUTH_SESSION_SECRET || '');
}

function ttlSeconds() {
  const value = Number(process.env.AUTH_SESSION_TTL_SECONDS || 43200);
  return Number.isFinite(value) && value > 0 ? value : 43200;
}

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function sign(payload) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

function issueSession({ username, roles }) {
  if (!secret()) {
    throw new Error('AUTH_SESSION_SECRET belum diset');
  }

  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: username,
    roles: Array.isArray(roles) ? roles : [],
    iat: now,
    exp: now + ttlSeconds()
  };
  const body = base64url(JSON.stringify(payload));
  const signature = sign(body);

  return {
    token: `${body}.${signature}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    roles: payload.roles
  };
}

function verifySession(token) {
  if (!secret()) return null;

  const [body, signature] = String(token || '').split('.');
  if (!body || !signature) return null;

  const expected = sign(body);
  const givenBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (
    givenBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(givenBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload?.sub || !payload?.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(header) {
  const result = {};
  if (!header) return result;

  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) result[key] = decodeURIComponent(value);
  }
  return result;
}

function getSession(request) {
  const cookies = parseCookies(request?.headers?.get?.('cookie'));
  return verifySession(cookies[COOKIE_NAME]);
}

function useSecureCookie() {
  const flag = String(process.env.AUTH_COOKIE_SECURE || '').toLowerCase();
  if (['true', '1', 'on', 'yes'].includes(flag)) return true;
  if (['false', '0', 'off', 'no'].includes(flag)) return false;
  return Boolean(process.env.WEBSITE_SITE_NAME || process.env.WEBSITE_INSTANCE_ID);
}

function sessionCookie(token) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${ttlSeconds()}`
  ];
  if (useSecureCookie()) parts.push('Secure');
  return parts.join('; ');
}

function clearSessionCookie() {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (useSecureCookie()) parts.push('Secure');
  return parts.join('; ');
}

module.exports = {
  COOKIE_NAME,
  issueSession,
  verifySession,
  getSession,
  parseCookies,
  sessionCookie,
  clearSessionCookie,
  ttlSeconds
};
