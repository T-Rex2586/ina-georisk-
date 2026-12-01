const { listBlobNames } = require('./blob');
const { readParquetBlob, readParquetBlobs } = require('./parquet');
const { withCache } = require('./cache');

const AIR_QUALITY_WEATHER_PREFIX = 'dashboard_air_quality_weather/';
const FIRE_HOTSPOTS_PREFIX = 'dashboard_fire_hotspots/';
const VOLCANO_STATUS_PREFIX = 'dashboard_volcano_status/';
const PROVINCE_RISK_PREFIX = 'analytics_province_risk_scorecard/';
const LEGACY_CITY_RISK_PREFIX = 'analytics_city_risk_scorecard/';
const NATIONAL_KPI_PREFIX = 'analytics_daily_national_kpi/';
const VOLCANO_SUMMARY_PREFIX = 'analytics_volcano_summary/';
const HOTSPOT_GRID_PREFIX = 'analytics_spatial_hotspot_grid/';
const ML_FEATURES_PREFIX = 'ml_karhutla_features/';

function recentMonthPrefixes(prefix, now = new Date(), count = 2) {
  const prefixes = new Set();
  const total = Math.max(1, Math.min(6, Number(count) || 2));
  for (let i = 0; i < total; i += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    prefixes.add(`${prefix}year=${year}/month=${month}/`);
    prefixes.add(`${prefix}year=${year}/month=${String(month).padStart(2, '0')}/`);
  }
  return [...prefixes];
}

function recentDayPrefixes(now = new Date(), days = 2) {
  const prefixes = [];
  const total = Math.max(1, Math.min(14, Number(days) || 2)) + 1;
  for (let i = 0; i < total; i += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    prefixes.push(`${FIRE_HOTSPOTS_PREFIX}acq_date=${date.toISOString().slice(0, 10)}/`);
  }
  return prefixes;
}

async function listParquetUnder(prefixes) {
  const names = new Set();
  for (const prefix of prefixes) {
    const found = await listBlobNames(prefix);
    for (const name of found) names.add(name);
  }
  return [...names];
}

async function readPartitioned(prefix, months = 2) {
  const names = await listParquetUnder(recentMonthPrefixes(prefix, new Date(), months));
  if (names.length === 0) {
    throw new Error(`Parquet ${prefix.replace(/\/$/, '')} tidak ditemukan di Gold`);
  }
  return readParquetBlobs(names);
}

async function readAll(prefix) {
  const names = await listParquetUnder([prefix]);
  if (names.length === 0) {
    throw new Error(`Parquet ${prefix.replace(/\/$/, '')} tidak ditemukan di Gold`);
  }
  return readParquetBlobs(names);
}

async function loadAirQualityWeatherRows() {
  return withCache('raw:air-quality-weather', () => readPartitioned(AIR_QUALITY_WEATHER_PREFIX, 2));
}

async function loadHotspotRows(days = 2) {
  // Batas atas hanya pengaman teknis; frontend bebas meminta rentang panjang.
  const safeDays = Math.max(1, Math.min(366, Number(days) || 2));
  return withCache(`raw:fire-hotspots:${safeDays}`, async () => {
    const names = await listParquetUnder(recentDayPrefixes(new Date(), safeDays));
    if (names.length === 0) {
      throw new Error(`Parquet hotspot ${safeDays} hari terakhir tidak ditemukan di Gold`);
    }

    const rows = [];
    const queue = [...names];
    const concurrency = Math.max(1, Math.min(4, names.length));

    async function worker() {
      while (queue.length > 0) {
        const name = queue.shift();
        try {
          const part = await readParquetBlob(name);
          const match = name.match(/acq_date=(\d{4}-\d{2}-\d{2})/);
          const acqDate = match ? match[1] : null;
          for (const row of part) {
            if (acqDate && (row.acq_date === undefined || row.acq_date === null)) {
              row.acq_date = acqDate;
            }
            rows.push(row);
          }
        } catch (err) {
          console.warn(`Gagal membaca Parquet hotspot ${name}: ${err.message}`);
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, worker));

    if (rows.length === 0) {
      throw new Error(`Tidak ada baris hotspot yang berhasil dibaca untuk ${safeDays} hari terakhir`);
    }
    return rows;
  });
}

async function loadVolcanoRows() {
  return withCache('raw:volcano-status', () => readAll(VOLCANO_STATUS_PREFIX));
}

async function loadProvinceRiskRows() {
  return withCache('raw:province-risk', async () => {
    try {
      return await readPartitioned(PROVINCE_RISK_PREFIX, 2);
    } catch (err) {
      return readPartitioned(LEGACY_CITY_RISK_PREFIX, 2);
    }
  });
}

async function loadNationalKpiRows() {
  return withCache('raw:national-kpi', () => readAll(NATIONAL_KPI_PREFIX));
}

async function loadVolcanoSummaryRows() {
  return withCache('raw:volcano-summary', () => readAll(VOLCANO_SUMMARY_PREFIX));
}

async function loadHotspotGridRows() {
  return withCache('raw:hotspot-grid', () => readPartitioned(HOTSPOT_GRID_PREFIX, 2));
}

async function loadMlFeatureRows() {
  return withCache('raw:ml-features', () => readPartitioned(ML_FEATURES_PREFIX, 2));
}

module.exports = {
  loadAirQualityWeatherRows,
  loadHotspotRows,
  loadVolcanoRows,
  loadProvinceRiskRows,
  loadNationalKpiRows,
  loadVolcanoSummaryRows,
  loadHotspotGridRows,
  loadMlFeatureRows
};
