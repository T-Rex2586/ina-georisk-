const { app } = require('@azure/functions');
const { jsonBody, fail } = require('../shared/http');
const { fetchMlCached, postMl } = require('../shared/mlClient');
const { authorize } = require('../shared/swaAuth');

function getQuery(request, name) {
  return new URL(request.url).searchParams.get(name) || undefined;
}

function maxPublicSeriesDays() {
  const value = Number(process.env.PUBLIC_ML_SERIES_MAX_DAYS || 30);
  return Number.isFinite(value) && value > 0 ? value : 30;
}

function toUtcDay(value) {
  const text = String(value || '').slice(0, 10);
  const ms = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : NaN;
}

function resolvePublicSeriesWindow(request) {
  const maxDays = maxPublicSeriesDays();
  const today = new Date().toISOString().slice(0, 10);
  const end = getQuery(request, 'end') || today;
  const endMs = toUtcDay(end);

  if (!Number.isFinite(endMs)) {
    return { error: 'Format end tidak valid (YYYY-MM-DD)' };
  }

  let start = getQuery(request, 'start');
  if (!start) {
    start = new Date(endMs - (maxDays - 1) * 86400000).toISOString().slice(0, 10);
  }

  const startMs = toUtcDay(start);
  if (!Number.isFinite(startMs)) {
    return { error: 'Format start tidak valid (YYYY-MM-DD)' };
  }

  const days = Math.round((endMs - startMs) / 86400000);
  if (days < 0) {
    return { error: 'Parameter start harus sebelum end' };
  }
  if (days > maxDays) {
    return {
      error:
        `Data publik maksimal ${maxDays} hari. ` +
        'Gunakan /api/ext/ml/series dengan token 12 jam untuk rentang lebih besar.'
    };
  }

  return { start, end };
}

async function handleRisk(request, context) {
  try {
    const province = getQuery(request, 'province');
    if (!province) return fail('Parameter province wajib diisi', 400);

    const days = getQuery(request, 'days') || '7';
    const payload = await fetchMlCached(
      `/api/risk?province=${encodeURIComponent(province)}&days=${encodeURIComponent(days)}`
    );
    return jsonBody(payload);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal memuat skor prediksi ML', 502);
  }
}

async function handleLatest(request, context) {
  try {
    const payload = await fetchMlCached('/api/risk/latest');
    return jsonBody(payload);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal memuat prediksi ML terbaru', 502);
  }
}

async function handleHistory(request, context) {
  try {
    const province = getQuery(request, 'province');
    if (!province) return fail('Parameter province wajib diisi', 400);

    const days = getQuery(request, 'days') || '30';
    const payload = await fetchMlCached(
      `/api/risk/history?province=${encodeURIComponent(province)}&days=${encodeURIComponent(days)}`
    );
    return jsonBody(payload);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal memuat riwayat prediksi ML', 502);
  }
}

async function handleModelMeta(request, context) {
  try {
    const payload = await fetchMlCached('/api/model/meta');
    return jsonBody(payload);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal memuat metadata model ML', 502);
  }
}

async function handleSeries(request, context) {
  try {
    const province = getQuery(request, 'province');
    if (!province) return fail('Parameter province wajib diisi', 400);

    const window = resolvePublicSeriesWindow(request);
    if (window.error) return fail(window.error, 400);

    const params = new URLSearchParams();
    params.set('province', province);
    params.set(
      'metrics',
      getQuery(request, 'metrics') || 'hotspot_count,frp_max,scar_pixels_30d'
    );
    params.set('start', window.start);
    params.set('end', window.end);

    const payload = await fetchMlCached(`/api/series?${params.toString()}`);
    return jsonBody(payload);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal memuat data series ML', 502);
  }
}

async function handlePredict(request, context) {
  const access = authorize(request, ['admin']);
  if (!access.ok) return fail(access.error, access.status);

  try {
    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return fail('Body JSON wajib berisi fitur prediksi', 400);
    }

    const payload = await postMl('/api/predict', body);
    return jsonBody(payload);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal menjalankan prediksi ML', 502);
  }
}

app.http('mlRisk', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'ml/risk',
  handler: handleRisk
});

app.http('mlRiskLatest', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'ml/risk/latest',
  handler: handleLatest
});

app.http('mlRiskHistory', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'ml/risk/history',
  handler: handleHistory
});

app.http('mlModelMeta', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'ml/model/meta',
  handler: handleModelMeta
});

app.http('mlSeries', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'ml/series',
  handler: handleSeries
});

app.http('mlPredict', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'ml/predict',
  handler: handlePredict
});
