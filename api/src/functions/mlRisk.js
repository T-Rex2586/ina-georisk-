const { app } = require('@azure/functions');
const { jsonBody, fail } = require('../shared/http');
const { fetchMlCached, postMl } = require('../shared/mlClient');

function getQuery(request, name) {
  return new URL(request.url).searchParams.get(name) || undefined;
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

    const params = new URLSearchParams();
    params.set('province', province);
    params.set(
      'metrics',
      getQuery(request, 'metrics') || 'hotspot_count,frp_max,scar_pixels_30d'
    );
    const start = getQuery(request, 'start');
    const end = getQuery(request, 'end');
    if (start) params.set('start', start);
    if (end) params.set('end', end);

    const payload = await fetchMlCached(`/api/series?${params.toString()}`);
    return jsonBody(payload);
  } catch (err) {
    context?.error?.(err);
    return fail(err.message || 'Gagal memuat data series ML', 502);
  }
}

async function handlePredict(request, context) {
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
