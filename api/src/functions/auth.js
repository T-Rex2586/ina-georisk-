const { app } = require('@azure/functions');
const { jsonBody, fail } = require('../shared/http');
const { checkRateLimit } = require('../shared/rateLimit');
const {
  getUser,
  createUser,
  hashPassword,
  verifyPassword,
  publicUser,
  seedDefaultUsers
} = require('../shared/userStore');
const {
  getSession,
  issueSession,
  sessionCookie,
  clearSessionCookie
} = require('../shared/authToken');

const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;
const LOGIN_LIMIT = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function clientKey(request) {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    request.headers.get('x-real-ip') ||
    'local'
  );
}

function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase();
}

function validateCredentials(username, password) {
  if (!USERNAME_PATTERN.test(username)) {
    return 'Username 3–32 karakter, hanya huruf kecil, angka, titik, garis bawah, atau strip.';
  }
  if (String(password || '').length < 8) {
    return 'Password minimal 8 karakter.';
  }
  if (String(password || '').length > 128) {
    return 'Password terlalu panjang.';
  }
  return null;
}

async function handleRegister(request, context) {
  try {
    const limited = checkRateLimit(
      `register:${clientKey(request)}`,
      5,
      60 * 60 * 1000
    );
    if (!limited.ok) {
      return jsonBody(
        { error: 'Terlalu banyak pendaftaran. Coba lagi nanti.' },
        429,
        { 'Cache-Control': 'no-store' }
      );
    }

    const body = await request.json().catch(() => ({}));
    const username = normalizeUsername(body.username);
    const password = String(body.password || '');
    const name = String(body.name || username).trim();
    const validation = validateCredentials(username, password);

    if (validation) return fail(validation, 400);
    if (await getUser(username)) return fail('Username sudah dipakai', 409);

    const user = await createUser({
      username,
      name,
      passwordHash: await hashPassword(password),
      roles: ['publik']
    });
    const session = issueSession({ username: user.username, roles: user.roles });

    return jsonBody(
      { user: publicUser(user), expiresAt: session.expiresAt },
      201,
      {
        'Cache-Control': 'no-store',
        'Set-Cookie': sessionCookie(session.token)
      }
    );
  } catch (error) {
    context?.error?.(error);
    const status = /belum diset/.test(error.message || '') ? 503 : 500;
    return fail(error.message || 'Gagal mendaftar', status);
  }
}

async function handleLogin(request, context) {
  try {
    await seedDefaultUsers();

    const body = await request.json().catch(() => ({}));
    const username = normalizeUsername(body.username);
    const password = String(body.password || '');
    const validation = validateCredentials(username, password);

    if (validation) return fail(validation, 400);

    const limited = checkRateLimit(
      `login:${clientKey(request)}:${username}`,
      LOGIN_LIMIT,
      LOGIN_WINDOW_MS
    );
    if (!limited.ok) {
      return jsonBody(
        { error: 'Terlalu banyak percobaan login. Coba lagi nanti.' },
        429,
        {
          'Cache-Control': 'no-store',
          'Retry-After': String(Math.ceil((limited.retryAfterMs || 0) / 1000))
        }
      );
    }

    const user = await getUser(username);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return fail('Username atau password salah', 401);
    }

    const session = issueSession({ username: user.username, roles: user.roles });
    return jsonBody(
      { user: publicUser(user), expiresAt: session.expiresAt },
      200,
      {
        'Cache-Control': 'no-store',
        'Set-Cookie': sessionCookie(session.token)
      }
    );
  } catch (error) {
    context?.error?.(error);
    const status = /belum diset/.test(error.message || '') ? 503 : 500;
    return fail(error.message || 'Gagal login', status);
  }
}

async function handleMe(request, context) {
  try {
    const session = getSession(request);
    if (!session) return jsonBody({ user: null }, 200, { 'Cache-Control': 'no-store' });

    const user = await getUser(session.sub);
    if (!user) {
      return jsonBody(
        { user: null },
        200,
        {
          'Cache-Control': 'no-store',
          'Set-Cookie': clearSessionCookie()
        }
      );
    }

    return jsonBody(
      { user: publicUser(user) },
      200,
      { 'Cache-Control': 'no-store' }
    );
  } catch (error) {
    context?.error?.(error);
    const status = /belum diset/.test(error.message || '') ? 503 : 500;
    return fail(error.message || 'Gagal memeriksa sesi', status);
  }
}

async function handleLogout() {
  return jsonBody(
    { ok: true },
    200,
    {
      'Cache-Control': 'no-store',
      'Set-Cookie': clearSessionCookie()
    }
  );
}

app.http('authRegister', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/register',
  handler: handleRegister
});

app.http('authLogin', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/login',
  handler: handleLogin
});

app.http('authLogout', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/logout',
  handler: handleLogout
});

app.http('authMe', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'auth/me',
  handler: handleMe
});
