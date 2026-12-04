import { fetchJson, postJson } from './dataApi';

/**
 * Kontrak MLOps GeoRisk.
 *
 * Peta memakai endpoint langsung ML Function App:
 *   GET /api/risk?province=<kode|nama>&days=<n>
 *   GET /api/model/meta
 *
 * Dashboard prediksi memakai BFF:
 *   GET /api/ml/risk/latest
 *   GET /api/ml/risk/history?province=<nama>&days=<n>
 *   GET /api/ml/series?...
 *   POST /api/ml/predict
 *
 * Endpoint GET bersifat anonymous dan mengirim CORS `*`, jadi tidak ada
 * function key di frontend. Kalau endpoint gagal, fungsi di sini mengembalikan
 * null — tidak ada angka pengganti.
 */

const ML_BASE = (
  import.meta.env.VITE_ML_API_BASE_URL || 'https://georisk-province-func.azurewebsites.net'
).replace(/\/+$/, '');

const FLAG = String(import.meta.env.VITE_SHOW_MLOPS || '').toLowerCase();

export const mlopsEnabled = FLAG === 'true' || FLAG === '1' || FLAG === 'on';

export const RISK_LEVELS = {
  rendah: { label: 'Rendah', color: '#10b981' },
  sedang: { label: 'Sedang', color: '#facc15' },
  tinggi: { label: 'Tinggi', color: '#f97316' },
  ekstrem: { label: 'Ekstrem', color: '#e5484d' }
};

const METRIC_LABELS = {
  auc: 'AUC',
  pr_auc: 'PR-AUC',
  roc_auc: 'ROC-AUC',
  brier: 'Brier',
  f1: 'F1',
  precision: 'Presisi',
  recall: 'Recall',
  accuracy: 'Akurasi',
  mae: 'MAE',
  rmse: 'RMSE'
};

const DRIVER_LABELS = {
  days_since_scar: 'Hari sejak bekas terbakar',
  scar_pixels_30d: 'Bekas terbakar 30 hari',
  scar_pixels_cum: 'Akumulasi bekas terbakar',
  scar_pixels: 'Bekas terbakar',
  frp_max: 'Intensitas api (FRP)',
  frp_mean: 'Intensitas api (FRP)',
  n_night: 'Jumlah deteksi hotspot',
  n_satellite: 'Jumlah deteksi satelit',
  wind_direction_mean: 'Arah angin',
  wind_speed_max: 'Kecepatan angin maksimum',
  precip_sum: 'Curah hujan',
  precip_3d: 'Curah hujan 3 hari',
  precip_7d: 'Curah hujan 7 hari',
  dry_days_7d: 'Hari kering 7 hari',
  temp_max: 'Suhu maksimum',
  temp_min: 'Suhu minimum',
  rh_mean: 'Kelembapan',
  pm25_max: 'PM2.5 maksimum',
  pm10_mean: 'PM10 rata-rata',
  co_mean: 'Karbon monoksida',
  us_aqi_max: 'AQI maksimum',
  hotspot_lag1: 'Hotspot hari sebelumnya',
  hotspot_lag3: 'Hotspot 3 hari sebelumnya',
  frp_lag1: 'FRP hari sebelumnya'
};

// Kode provinsi Papua di model memakai suffix, sedangkan data wilayah web
// masih memakai kode lama dan bahkan menduplikasi 91/92. Karena itu mapping
// dilakukan berdasarkan nama provinsi.
const PAPUA_MODEL_CODE = {
  papua: '91-A',
  'papua barat': '92-A',
  'papua pegunungan': '91-B',
  'papua selatan': '91-C',
  'papua tengah': '91-D',
  'papua barat daya': '92-B'
};

const LEGACY_CODE_ALIASES = {
  91: '91-A',
  92: '92-A'
};

export function toModelCode(code, provinceName) {
  const nameKey = String(provinceName || '').trim().toLowerCase();
  if (PAPUA_MODEL_CODE[nameKey]) return PAPUA_MODEL_CODE[nameKey];

  const raw = String(code ?? '').trim();
  return LEGACY_CODE_ALIASES[raw] || raw;
}

async function fetchMlJson(path, { timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${ML_BASE}${path}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error(`ML ${path} HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}


function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function ratioOrNull(value) {
  const parsed = numberOrNull(value);
  if (parsed === null) return null;
  return Math.max(0, Math.min(1, parsed > 1 ? parsed / 100 : parsed));
}

function normalizeDrivers(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(item => item && typeof item === 'object' && item.label)
    .map(item => {
      const key = String(item.label);
      return {
        key,
        label: DRIVER_LABELS[key] || key.replace(/_/g, ' '),
        weight: ratioOrNull(item.weight ?? item.value)
      };
    })
    .slice(0, 5);
}

function normalizeModel(raw) {
  if (!raw || typeof raw !== 'object' || !raw.version) return null;
  return {
    name: raw.name ? String(raw.name) : null,
    version: String(raw.version),
    trainedAt: raw.trainedAt ? String(raw.trainedAt) : null
  };
}

export function normalizeRisk(payload) {
  const data = payload?.data;
  if (!data || typeof data !== 'object') return null;

  const score = numberOrNull(data.score);
  if (score === null) return null;

  const province =
    data.province && typeof data.province === 'object'
      ? data.province.name || null
      : data.province || null;
  const provinceCode =
    data.province && typeof data.province === 'object'
      ? data.province.code || null
      : null;
  const levelKey = String(data.level || '').toLowerCase();

  return {
    province,
    provinceCode,
    score: Math.max(0, Math.min(100, score)),
    level: RISK_LEVELS[levelKey] ? levelKey : null,
    confidence: ratioOrNull(data.confidence),
    horizonDays: numberOrNull(data.horizonDays),
    drivers: normalizeDrivers(data.drivers),
    model: normalizeModel(data.model),
    updatedAt: payload?.updatedAt || null
  };
}

export function normalizeModelMeta(payload) {
  const data = payload?.data;
  if (!data || typeof data !== 'object' || !data.version) return null;

  const metrics = Object.entries(data.metrics || {})
    .map(([key, value]) => ({
      key,
      label: METRIC_LABELS[key] || key.toUpperCase(),
      value: numberOrNull(value)
    }))
    .filter(item => item.value !== null);

  const allFeatures = Array.isArray(data.features)
    ? data.features.filter((item) => typeof item === 'string')
    : [];

  return {
    version: String(data.version),
    trainedAt: data.trainedAt ? String(data.trainedAt) : null,
    trainRows: numberOrNull(data.trainRows),
    metrics,
    features: allFeatures.slice(0, 12),
    allFeatures,
    lastRun: data.lastRun && typeof data.lastRun === 'object'
      ? {
          status: data.lastRun.status ? String(data.lastRun.status) : null,
          at: data.lastRun.at ? String(data.lastRun.at) : null
        }
      : null
  };
}

export function normalizeLatestRisks(payload) {
  const items = Array.isArray(payload?.predictions)
    ? payload.predictions
    : Array.isArray(payload?.items)
      ? payload.items
      : [];

  return {
    validDate: payload?.valid_date || null,
    horizon: payload?.horizon || null,
    modelVersion: payload?.model_version || null,
    topk: payload?.topk || null,
    items: items
      .map((item) => ({
        province: item.province ? String(item.province) : '',
        date: item.date ? String(item.date) : null,
        probability: ratioOrNull(item.risk_probability),
        flag: item.risk_flag === 1 || item.risk_flag === true,
        rank: numberOrNull(item.rank),
        tier: item.tier ? String(item.tier) : null,
        drivers: Array.isArray(item.top_drivers)
          ? item.top_drivers.filter((value) => typeof value === 'string').slice(0, 5)
          : []
      }))
      .filter((item) => item.province)
  };
}

export function normalizeRiskHistory(payload) {
  const points = Array.isArray(payload?.points) ? payload.points : [];

  return {
    province: payload?.province || null,
    days: numberOrNull(payload?.days),
    modelVersion: payload?.model_version || null,
    points: points
      .map((point) => ({
        date: point.date ? String(point.date) : null,
        probability: ratioOrNull(point.risk_probability),
        flag: point.risk_flag === 1 || point.risk_flag === true,
        tier: point.tier ? String(point.tier) : null,
        actualNextDay:
          point.actual_d0_d2 === null || point.actual_d0_d2 === undefined
            ? null
            : numberOrNull(point.actual_d0_d2)
      }))
      .filter((point) => point.date)
  };
}

export function normalizeSeries(payload) {
  const points = Array.isArray(payload?.points) ? payload.points : [];
  const metrics = Array.isArray(payload?.metrics) ? payload.metrics : [];

  return {
    province: payload?.province || null,
    metrics,
    points: points
      .map((point) => {
        const row = { date: point.date ? String(point.date) : null };
        metrics.forEach((metric) => {
          row[metric] = numberOrNull(point[metric]);
        });
        return row;
      })
      .filter((point) => point.date)
  };
}

export async function fetchSeries({
  province,
  metrics = ['hotspot_count', 'frp_max', 'scar_pixels_30d'],
  start,
  end
} = {}) {
  if (!mlopsEnabled) return null;

  const name = String(province ?? '').trim();
  if (!name) return null;

  const params = new URLSearchParams();
  params.set('province', name);
  params.set('metrics', metrics.join(','));
  if (start) params.set('start', start);
  if (end) params.set('end', end);

  try {
    const payload = await fetchJson(`/ml/series?${params.toString()}`, {
      timeoutMs: 30000
    });
    return normalizeSeries(payload);
  } catch (err) {
    console.info('[mlops] Endpoint /ml/series belum tersedia:', err.message);
    return null;
  }
}

export async function predictManual(payload) {
  if (!mlopsEnabled) return null;

  return postJson('/ml/predict', payload, { timeoutMs: 60000 });
}

export async function fetchRisk({ province, provinceName, days = 7 } = {}) {
  if (!mlopsEnabled) return null;

  const code = toModelCode(province, provinceName);
  if (!code) return null;

  try {
    const payload = await fetchMlJson(
      `/api/risk?province=${encodeURIComponent(code)}&days=${encodeURIComponent(days)}`
    );
    return normalizeRisk(payload);
  } catch (err) {
    console.info('[mlops] Endpoint ML /api/risk belum tersedia:', err.message);
    return null;
  }
}

export async function fetchModelMeta() {
  if (!mlopsEnabled) return null;

  try {
    const payload = await fetchMlJson('/api/model/meta');
    return normalizeModelMeta(payload);
  } catch (err) {
    console.info('[mlops] Endpoint ML /api/model/meta belum tersedia:', err.message);
    return null;
  }
}

export async function fetchLatestRisks() {
  if (!mlopsEnabled) return null;

  try {
    const payload = await fetchJson('/ml/risk/latest', { timeoutMs: 30000 });
    return normalizeLatestRisks(payload);
  } catch (err) {
    console.info('[mlops] Endpoint /ml/risk/latest belum tersedia:', err.message);
    return null;
  }
}

export async function fetchRiskHistory({ province, days = 30 } = {}) {
  if (!mlopsEnabled) return null;

  const name = String(province ?? '').trim();
  if (!name) return null;

  try {
    const payload = await fetchJson(
      `/ml/risk/history?province=${encodeURIComponent(name)}&days=${encodeURIComponent(days)}`,
      { timeoutMs: 30000 }
    );
    return normalizeRiskHistory(payload);
  } catch (err) {
    console.info('[mlops] Endpoint /ml/risk/history belum tersedia:', err.message);
    return null;
  }
}
