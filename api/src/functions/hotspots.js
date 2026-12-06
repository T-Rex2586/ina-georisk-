const { app } = require('@azure/functions');
const { loadHotspotRows } = require('../shared/gold');
const { normalizeHotspots } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

const MAX_HOTSPOTS = Number(process.env.MAX_HOTSPOTS || 5000);

// Rem darurat saja, bukan batas produk. Rentang tanggal di frontend bebas;
// angka ini hanya mencegah permintaan seperti ?days=999999 menghabiskan kuota.
const MAX_DAYS = Number(process.env.MAX_HOTSPOT_DAYS || 366);

async function handle(request, context) {
  try {
    const requestedDays = Number(request.query.get('days')) || 2;
    const days = Math.max(1, Math.min(MAX_DAYS, requestedDays));
    const rows = await loadHotspotRows(days);
    const data = normalizeHotspots(rows, { limit: MAX_HOTSPOTS });
    return ok(data, {
      source: 'azure-gold',
      dataset: 'dashboard_fire_hotspots',
      isFallback: false,
      days,
      rows: rows.length,
      count: data.length,
      truncated: rows.length > data.length
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat titik panas dari Azure Gold', 502);
  }
}

app.http('hotspots', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'hotspots',
  handler: handle
});
