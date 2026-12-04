/**
 * Kontrak MLOps FireSense.
 *
 * Semua UI yang bergantung pada model hanya membaca dua endpoint ini:
 *   GET /api/risk?province=<kode>&days=<n>
 *   GET /api/model/meta
 *
 * Aturan: kalau endpoint belum ada atau bentuk responsnya tidak sesuai,
 * fungsi di sini mengembalikan null. Tidak ada angka pengganti, tidak ada
 * default yang dikarang. Komponen yang menerima null wajib menyembunyikan
 * dirinya (halaman publik) atau menampilkan status "belum aktif" (dashboard).
 */

const FLAG = String(import.meta.env.VITE_SHOW_MLOPS || '').toLowerCase();

export const mlopsEnabled = FLAG === 'true' || FLAG === '1' || FLAG === 'on';

const ML_BASE = (
  import.meta.env.VITE_ML_API_BASE_URL ||
  'https://georisk-province-func.azurewebsites.net'
).replace(/\/+$/, '');

async function fetchMlJson(path, { timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${ML_BASE}${path}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error(`ML API ${path} HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export const RISK_LEVELS = {
  rendah: { label: 'Rendah', color: '#10b981' },
  sedang: { label: 'Sedang', color: '#facc15' },
  tinggi: { label: 'Tinggi', color: '#f97316' },
  ekstrem: { label: 'Ekstrem', color: '#e5484d' }
};

const METRIC_LABELS = {
  auc: 'AUC',
  f1: 'F1',
  precision: 'Presisi',
  recall: 'Recall',
  accuracy: 'Akurasi',
  mae: 'MAE',
  rmse: 'RMSE'
};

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
    .map(item => ({
      label: String(item.label),
      weight: ratioOrNull(item.weight ?? item.value)
    }))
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

  const levelKey = String(data.level || '').toLowerCase();

  return {
    province: data.province || null,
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

  const features = Array.isArray(data.features)
    ? data.features.filter(item => typeof item === 'string').slice(0, 12)
    : [];

  return {
    version: String(data.version),
    trainedAt: data.trainedAt ? String(data.trainedAt) : null,
    trainRows: numberOrNull(data.trainRows),
    metrics,
    features,
    lastRun: data.lastRun && typeof data.lastRun === 'object'
      ? {
          status: data.lastRun.status ? String(data.lastRun.status) : null,
          at: data.lastRun.at ? String(data.lastRun.at) : null
        }
      : null
  };
}

export async function fetchRisk({ province, days = 7 } = {}) {
  if (!mlopsEnabled) return null;

  const code = String(province ?? '').trim();
  if (!code) return null;

  try {
    const payload = await fetchMlJson(
      `/api/risk?province=${encodeURIComponent(code)}&days=${encodeURIComponent(days)}`
    );
    return normalizeRisk(payload);
  } catch (err) {
    console.info('[mlops] Endpoint /risk belum tersedia:', err.message);
    return null;
  }
}

export async function fetchModelMeta() {
  if (!mlopsEnabled) return null;

  try {
    const payload = await fetchMlJson('/api/model/meta');
    return normalizeModelMeta(payload);
  } catch (err) {
    console.info('[mlops] Endpoint /model/meta belum tersedia:', err.message);
    return null;
  }
}
