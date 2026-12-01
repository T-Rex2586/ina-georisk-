const { app } = require('@azure/functions');
const { loadNationalKpiRows } = require('../shared/gold');
const { normalizeNationalKpi } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rows = await loadNationalKpiRows();
    const data = normalizeNationalKpi(rows);
    if (data.length === 0) {
      return fail('Data KPI nasional tidak tersedia di Azure Gold', 502);
    }
    return ok(data, {
      source: 'azure-gold',
      dataset: 'analytics_daily_national_kpi',
      isFallback: false,
      count: data.length,
      latest: data[data.length - 1]
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat KPI nasional dari Azure Gold', 502);
  }
}

app.http('nationalKpi', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'national-kpi',
  handler: handle
});
