const crypto = require('crypto');
const { app } = require('@azure/functions');
const { jsonBody, fail } = require('../shared/http');
const { fetchMlCached, postMl } = require('../shared/mlClient');
const { issueToken, requireToken, registrationKeyValid } = require('../shared/mlToken');
const { checkRateLimit } = require('../shared/rateLimit');

function getQuery(request, name) {
  return new URL(request.url).searchParams.get(name) || undefined;
}

function maxRate() {
  const value = Number(process.env.ML_RATE_LIMIT_PER_HOUR || 60);
  return Number.isFinite(value) && value > 0 ? value : 60;
}

function maxSeriesDays() {
  const value = Number(process.env.ML_SERIES_MAX_DAYS || 90);
  return Number.isFinite(value) && value > 0 ? value : 90;
}

function maxPredictRows() {
  const value = Number(process.env.ML_PREDICT_MAX_ROWS || 100);
  return Number.isFinite(value) && value > 0 ? value : 100;
}

function rateLimitResponse(payload) {
  const rate = checkRateLimit(payload.sub, maxRate(), 60 * 60 * 1000);
  if (rate.ok) return null;
  return jsonBody(
    { error: 'Rate limit terlampaui. Coba lagi nanti.' },
    429,
    { 'Retry-After': String(Math.ceil((rate.retryAfterMs || 0) / 1000)) }
  );
}

async function handleRegister(request, context) {
  try {
    const body = await request.json().catch(() => ({}));
    const registrationKey =
      body.registrationKey || request.headers.get('x-registration-key');

    if (!registrationKeyValid(registrationKey)) {
      return fail('Registration key tidak valid', 401);
    }

    const name = String(body.name || body.email || 'external-client').slice(0, 120);
    const email = body.email ? String(body.email).slice(0, 160) : null;
    const clientId = crypto.randomUUID();
    const token = issueToken({ clientId, name, email });

    return jsonBody({
      token: token.token,
      expiresAt: token.expiresAt,
      scope: token.scope,
      clientId
    });
  } catch (err) {
    context?.error?.(err);
    const status = /belum diset/.test(err.message || '') ? 503 : 500;
    return fail(err.message || 'Gagal registrasi', status);
  }
}

async function handleSeries(request, context) {
  let payload;
  try {
    payload = requireToken(request);
  } catch (err) {
    return fail(err.message || 'Token tidak valid', 401);
  }

  const limited = rateLimitResponse(payload);
  if (limited) return limited;

  try {
    const province = getQuery(request, 'province');
    const start = getQuery(request, 'start');
    const end = getQuery(request, 'end');

    if (!province) return fail('Parameter province wajib diisi', 400);
    if (!start || !end) {
      return fail('Parameter start dan end wajib diisi (format YYYY-MM-DD)', 400);
    }

    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      return fail('Format start/end tidak valid', 400);
    }

    const days = Math.round((endMs - startMs) / 86400000);
    if (days < 0 || days > maxSeriesDays()) {
      return fail(`Rentang data maksimal ${maxSeriesDays()} hari`, 400);
    }

    const params = new URLSearchParams();
    params.set('province', province);
    params.set(
      'metrics',
      getQuery(request, 'metrics') || 'hotspot_count,frp_max,scar_pixels_30d'
    );
    params.set('start', start);
    params.set('end', end);

    const result = await fetchMlCached(`/api/series?${params.toString()}`);
    return jsonBody(result);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal memuat data series eksternal', 502);
  }
}

async function handlePredict(request, context) {
  let payload;
  try {
    payload = requireToken(request);
  } catch (err) {
    return fail(err.message || 'Token tidak valid', 401);
  }

  const limited = rateLimitResponse(payload);
  if (limited) return limited;

  try {
    const body = await request.json();
    if (!body || !Array.isArray(body.data) || body.data.length === 0) {
      return fail('Body harus berisi "data" berupa array fitur', 400);
    }
    if (body.data.length > maxPredictRows()) {
      return fail(`Maksimal ${maxPredictRows()} baris per request`, 400);
    }

    const result = await postMl('/api/predict', body);
    return jsonBody(result);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal menjalankan prediksi eksternal', 502);
  }
}

app.http('extRegister', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'ext/register',
  handler: handleRegister
});

app.http('extSeries', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'ext/ml/series',
  handler: handleSeries
});

app.http('extPredict', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'ext/ml/predict',
  handler: handlePredict
});
