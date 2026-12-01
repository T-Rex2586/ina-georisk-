const { app } = require('@azure/functions');
const { loadVolcanoSummaryRows } = require('../shared/gold');
const { normalizeVolcanoSummary } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rows = await loadVolcanoSummaryRows();
    const data = normalizeVolcanoSummary(rows);
    return ok(data, {
      source: 'azure-gold',
      dataset: 'analytics_volcano_summary',
      isFallback: false,
      count: data.length
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat ringkasan gunung api dari Azure Gold', 502);
  }
}

app.http('volcanoSummary', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'volcano-summary',
  handler: handle
});
