const fs = require('fs');
const path = require('path');

if (!process.env.GOLD_CONTAINER_SAS_URL) {
  const localSettings = path.join(__dirname, '..', 'local.settings.json');
  if (fs.existsSync(localSettings)) {
    const parsed = JSON.parse(fs.readFileSync(localSettings, 'utf8'));
    Object.assign(process.env, parsed.Values || {});
  }
}

function safeJson(value) {
  return JSON.stringify(value, (_key, val) => (typeof val === 'bigint' ? val.toString() : val));
}

const DATASETS = [
  'dashboard_air_quality_weather/',
  'dashboard_fire_hotspots/',
  'dashboard_volcano_status/',
  'analytics_province_risk_scorecard/',
  'analytics_daily_national_kpi/',
  'analytics_spatial_hotspot_grid/',
  'analytics_volcano_summary/',
  'ml_karhutla_features/'
];

async function main() {
  const { listBlobNames } = require('../src/shared/blob');
  const { readParquetBlob } = require('../src/shared/parquet');

  console.log('Memeriksa container Gold (read-only)...\n');

  for (const prefix of DATASETS) {
    const names = await listBlobNames(prefix);
    console.log(`${prefix} -> ${names.length} file parquet`);
    for (const name of names.slice(0, 3)) {
      console.log(`   ${name}`);
    }
  }

  const airQualityFiles = await listBlobNames('dashboard_air_quality_weather/');
  if (airQualityFiles.length > 0) {
    const sampleName = airQualityFiles[airQualityFiles.length - 1];
    const rows = await readParquetBlob(sampleName);
    console.log(`\nContoh AQI/cuaca: ${sampleName}`);
    console.log(`Jumlah baris: ${rows.length}`);
    console.log(`Kolom: ${Object.keys(rows[0] || {}).join(', ')}`);
    console.log(`Baris pertama: ${safeJson(rows[0])}`);
  }

  const hotspotFiles = await listBlobNames('dashboard_fire_hotspots/');
  if (hotspotFiles.length > 0) {
    const sampleName = hotspotFiles[hotspotFiles.length - 1];
    const rows = await readParquetBlob(sampleName);
    console.log(`\nContoh hotspot: ${sampleName}`);
    console.log(`Jumlah baris: ${rows.length}`);
    console.log(`Kolom: ${Object.keys(rows[0] || {}).join(', ')}`);
    console.log(`Baris pertama: ${safeJson(rows[0])}`);
  }

  const volcanoFiles = await listBlobNames('dashboard_volcano_status/');
  if (volcanoFiles.length > 0) {
    const rows = await readParquetBlob(volcanoFiles[volcanoFiles.length - 1]);
    console.log(`\nContoh gunung: ${volcanoFiles[volcanoFiles.length - 1]}`);
    console.log(`Jumlah baris: ${rows.length}`);
    console.log(`Kolom: ${Object.keys(rows[0] || {}).join(', ')}`);
    console.log(`Baris pertama: ${safeJson(rows[0])}`);
  }

  const riskFiles = await listBlobNames('analytics_province_risk_scorecard/');
  if (riskFiles.length > 0) {
    const rows = await readParquetBlob(riskFiles[riskFiles.length - 1]);
    console.log(`\nContoh risiko provinsi: ${riskFiles[riskFiles.length - 1]}`);
    console.log(`Jumlah baris: ${rows.length}`);
    console.log(`Kolom: ${Object.keys(rows[0] || {}).join(', ')}`);
    console.log(`Baris pertama: ${safeJson(rows[0])}`);
  }
}

main().catch(err => {
  console.error('Gagal verifikasi Gold:', err.message);
  process.exitCode = 1;
});
