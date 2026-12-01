const { app } = require('@azure/functions');
const { loadProvinceRiskRows } = require('../shared/gold');
const { normalizeProvinceRisk } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rows = await loadProvinceRiskRows();
    const data = normalizeProvinceRisk(rows);
    if (data.length === 0) {
      return fail('Data skor risiko provinsi tidak tersedia di Azure Gold', 502);
    }
    return ok(data, {
      source: 'azure-gold',
      dataset: 'analytics_province_risk_scorecard',
      isFallback: false,
      count: data.length
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat skor risiko provinsi dari Azure Gold', 502);
  }
}

app.http('provinceRisk', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'province-risk',
  handler: handle
});
