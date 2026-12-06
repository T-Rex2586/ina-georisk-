const { app } = require('@azure/functions');
const { loadAirQualityWeatherRows } = require('../shared/gold');
const { normalizeWeatherProvinces } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rawDate = String(request.query.get('date') || '').trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
    const rows = await loadAirQualityWeatherRows();
    const base = normalizeWeatherProvinces(rows, { date });
    if (base.length === 0) {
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
      return fail('Data cuaca tidak tersedia di Azure Gold', 502);
    }

    const province = String(request.query.get('province') || '').trim().toLowerCase();
    const data = province
      ? base.filter(item => item.province.toLowerCase() === province || item.id === province)
      : base;

    return ok(data, {
      source: 'azure-gold',
      dataset: 'dashboard_air_quality_weather',
      isFallback: false,
      count: data.length,
      requestedDate: date
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat cuaca dari Azure Gold', 502);
  }
}

app.http('weather', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'weather',
  handler: handle
});
