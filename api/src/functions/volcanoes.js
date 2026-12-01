const { app } = require('@azure/functions');
const { loadVolcanoRows } = require('../shared/gold');
const { normalizeVolcanoes } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rows = await loadVolcanoRows();
    const data = normalizeVolcanoes(rows);
    return ok(data, {
      source: 'azure-gold',
      dataset: 'dashboard_volcano_status',
      isFallback: false,
      count: data.length,
      withCoordinates: data.filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lon)).length
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat status gunung api dari Azure Gold', 502);
  }
}

app.http('volcanoes', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'volcanoes',
  handler: handle
});
