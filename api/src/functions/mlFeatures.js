const { app } = require('@azure/functions');
const { loadMlFeatureRows } = require('../shared/gold');
const { normalizeMlFeatures } = require('../shared/normalize');
const { ok, fail } = require('../shared/http');

async function handle(request, context) {
  try {
    const rows = await loadMlFeatureRows();
    const data = normalizeMlFeatures(rows);
    return ok(data, {
      source: 'azure-gold',
      dataset: 'ml_karhutla_features',
      isFallback: false,
      count: data.length,
      note: 'Feature store, bukan output inference model.'
    });
  } catch (err) {
    context.error(err);
    return fail(err.message || 'Gagal memuat fitur ML dari Azure Gold', 502);
  }
}

app.http('mlFeatures', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'ml-features',
  handler: handle
});
