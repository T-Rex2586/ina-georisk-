const { app } = require('@azure/functions');
const { loadAirQualityWeatherRows } = require('../shared/gold');
const { normalizeAirQuality } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rawDate = String(request.query.get('date') || '').trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
    const rows = await loadAirQualityWeatherRows();
    const data = normalizeAirQuality(rows, { date });
    if (data.length === 0) {
      if (date) {
        return ok([], {
          source: 'azure-gold',
          dataset: 'dashboard_air_quality_weather',
          isFallback: false,
          count: 0,
          requestedDate: date,
          available: false
        });
      }
      return fail('Data kualitas udara tidak tersedia di Gold', 502);
    }
    return ok(data, {
      source: 'azure-gold',
      dataset: 'dashboard_air_quality_weather',
      isFallback: false,
      count: data.length,
      requestedDate: date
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
