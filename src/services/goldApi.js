const API_BASE = (import.meta.env.VITE_API_BASE || '/api').replace(/\/$/, '');
const SNAPSHOT_URL = '/dashboard-snapshot.json';
const API_TIMEOUT = 30000;
const SNAPSHOT_TIMEOUT = 10000;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url, timeout = API_TIMEOUT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store'
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} untuk ${url}`);
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function provinceKey(value) {
  return value ? String(value).trim().toUpperCase() : null;
}

function buildLocationProvinceMap(locations) {
  const map = new Map();
  if (!Array.isArray(locations)) return map;
  locations.forEach((row) => {
    if (row.location && row.province) {
      map.set(row.location, row.province);
    }
  });
  return map;
}

function normalizeProvinces(meta, locationToProvince) {
  if (Array.isArray(meta.provinces) && meta.provinces.length) {
    return meta.provinces.map((row) => {
      const province = row.province || row.location || null;
      return {
        ...row,
        province,
        provinceKey: row.provinceKey || provinceKey(province)
      };
    });
  }

  if (Array.isArray(meta.locations)) {
    const seen = new Map();
    meta.locations.forEach((row) => {
      const province = row.province || locationToProvince.get(row.location) || row.location;
      if (!province) return;
      const key = provinceKey(province);
      if (!seen.has(key)) {
        seen.set(key, {
          provinceKey: key,
          province,
          latitude: row.latitude ?? null,
          longitude: row.longitude ?? null
        });
      }
    });
    return [...seen.values()];
  }

  return [];
}

function normalizeRow(row, locationToProvince) {
  const province =
    row.province || locationToProvince.get(row.location) || row.location || null;
  return {
    ...row,
    province,
    provinceKey: row.provinceKey || provinceKey(province)
  };
}

function normalizeRows(rows, locationToProvince) {
  return Array.isArray(rows) ? rows.map((row) => normalizeRow(row, locationToProvince)) : [];
}

function normalize(data) {
  const meta = data?.meta || {};
  const locationToProvince = buildLocationProvinceMap(meta.locations);
  const provinces = normalizeProvinces(meta, locationToProvince);

  const provinceRiskLatest = normalizeRows(
    data?.provinceRiskLatest || data?.cityRiskLatest,
    locationToProvince
  );
  const provinceRiskHeatmap = normalizeRows(
    data?.provinceRiskHeatmap || data?.cityRiskHeatmap,
    locationToProvince
  );
  const pollutants = normalizeRows(data?.pollutants, locationToProvince);
  const pollutantsDaily = normalizeRows(data?.pollutantsDaily, locationToProvince);
  const weatherScatter = normalizeRows(data?.weatherScatter, locationToProvince);

  const riskLevels =
    Array.isArray(meta.riskLevels) && meta.riskLevels.length
      ? meta.riskLevels
      : ['Rendah', 'Sedang', 'Tinggi'];
  const aqiCategories = Array.isArray(meta.aqiCategories) ? meta.aqiCategories : [];
  const activityLevels = Array.isArray(meta.activityLevels) ? meta.activityLevels : [];

  return {
    source: data?.source || 'snapshot',
    generatedAt: data?.generatedAt || null,
    meta: {
      dateRange: meta.dateRange || { min: null, max: null },
      latestDate: meta.latestDate || null,
      provinces,
      riskLevels,
      aqiCategories,
      activityLevels
    },
    kpi: {
      latest: data?.kpi?.latest || null,
      previous: data?.kpi?.previous || null
    },
    nationalTrend: Array.isArray(data?.nationalTrend) ? data.nationalTrend : [],
    provinceRiskLatest,
    provinceRiskHeatmap,
    riskDistribution: Array.isArray(data?.riskDistribution) ? data.riskDistribution : [],
    aqiDistribution: Array.isArray(data?.aqiDistribution) ? data.aqiDistribution : [],
    pollutants,
    pollutantsDaily,
    weatherScatter,
    volcano: {
      lastUpdated: data?.volcano?.lastUpdated || null,
      items: Array.isArray(data?.volcano?.items) ? data.volcano.items : [],
      summary: Array.isArray(data?.volcano?.summary) ? data.volcano.summary : []
    },
    hotspots: Array.isArray(data?.hotspots) ? data.hotspots : []
  };
}

async function fetchLiveDashboard(force) {
  const query = force ? '?refresh=1' : '';
  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetchJson(`${API_BASE}/dashboard${query}`, API_TIMEOUT);
    } catch (error) {
      lastError = error;
      if (attempt === 0) await delay(2000);
    }
  }

  throw lastError;
}

export async function loadGoldDashboard({ force = false, allowSnapshot = true } = {}) {
  let apiError = null;

  try {
    const payload = await fetchLiveDashboard(force);
    const data = normalize({ ...payload, source: 'live' });
    return { data, source: 'live' };
  } catch (error) {
    apiError = error;
  }

  if (!allowSnapshot) {
    throw apiError;
  }

  try {
    const payload = await fetchJson(SNAPSHOT_URL, SNAPSHOT_TIMEOUT);
    const data = normalize(payload);
    return { data, source: data.source };
  } catch (snapshotError) {
    const message = `API: ${apiError?.message || 'gagal'} · Snapshot: ${snapshotError.message}`;
    const error = new Error(message);
    error.cause = { apiError, snapshotError };
    throw error;
  }
}

export { normalize };
