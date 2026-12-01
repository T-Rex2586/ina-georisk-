const { app } = require('@azure/functions');
const { loadAirQualityWeatherRows } = require('../shared/gold');
const { normalizeWeatherProvinces } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rows = await loadAirQualityWeatherRows();
    let data = normalizeWeatherProvinces(rows);
    if (data.length === 0) {
      return fail('Data cuaca tidak tersedia di Azure Gold', 502);
    }

    const province = String(request.query.get('province') || '').trim().toLowerCase();
    if (province) {
      data = data.filter(item =>
        item.province.toLowerCase() === province || item.id === province
      );
    }

    return ok(data, {
      source: 'azure-gold',
      dataset: 'dashboard_air_quality_weather',
      isFallback: false,
      count: data.length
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
