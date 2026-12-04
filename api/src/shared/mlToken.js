const crypto = require('crypto');

function secret() {
  return String(process.env.ML_TOKEN_SECRET || '');
}

function ttlSeconds() {
  const value = Number(process.env.ML_TOKEN_TTL_SECONDS || 43200);
  return Number.isFinite(value) && value > 0 ? value : 43200;
}

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function sign(payload) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

function issueToken({ clientId, name, email }) {
  if (!secret()) {
    throw new Error('ML_TOKEN_SECRET belum diset');
  }

  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: clientId,
    name: name || null,
    email: email || null,
    scope: ['series', 'predict'],
    iat: now,
    exp: now + ttlSeconds()
  };
  const body = base64url(JSON.stringify(payload));
  const signature = sign(body);

  return {
    token: `${body}.${signature}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    scope: payload.scope
  };
}

function verifyToken(token) {
  if (!secret()) {
    throw new Error('ML_TOKEN_SECRET belum diset');
  }

  const [body, signature] = String(token || '').split('.');
  if (!body || !signature) {
    throw new Error('Token tidak valid');
  }

  const expected = sign(body);
  const givenBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (
    givenBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(givenBuffer, expectedBuffer)
  ) {
    throw new Error('Token tidak valid');
  }

  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error('Token kedaluwarsa');
  }

  return payload;
}

function requireToken(request) {
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new Error('Authorization Bearer token wajib');
  }
  return verifyToken(match[1]);
}

function registrationKeyValid(value) {
  const expected = String(process.env.ML_REGISTRATION_KEY || '');
  if (!expected) {
    throw new Error('ML_REGISTRATION_KEY belum diset');
  }

  const given = String(value || '');
  const givenBuffer = Buffer.from(given);
  const expectedBuffer = Buffer.from(expected);

  return (
    givenBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(givenBuffer, expectedBuffer)
  );
}

module.exports = {
  issueToken,
  verifyToken,
  requireToken,
  registrationKeyValid
};
