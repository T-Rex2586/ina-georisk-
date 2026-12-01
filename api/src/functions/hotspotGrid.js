const { app } = require('@azure/functions');
const { loadHotspotGridRows } = require('../shared/gold');
const { normalizeHotspotGrid } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rows = await loadHotspotGridRows();
    const data = normalizeHotspotGrid(rows, { limit: 3000 });
    return ok(data, {
      source: 'azure-gold',
      dataset: 'analytics_spatial_hotspot_grid',
      isFallback: false,
      count: data.length
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat grid hotspot dari Azure Gold', 502);
  }
}

app.http('hotspotGrid', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'hotspot-grid',
  handler: handle
});
