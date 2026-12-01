const { app } = require('@azure/functions');
const { loadAirQualityWeatherRows } = require('../shared/gold');
const { normalizeAirQuality } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rows = await loadAirQualityWeatherRows();
    const data = normalizeAirQuality(rows);
    if (data.length === 0) {
      return fail('Data kualitas udara tidak tersedia di Gold', 502);
    }
    return ok(data, {
      source: 'azure-gold',
      dataset: 'dashboard_air_quality_weather',
      isFallback: false,
      count: data.length
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat kualitas udara dari Azure Gold', 502);
  }
}

app.http('airQuality', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'air-quality',
  handler: handle
});
