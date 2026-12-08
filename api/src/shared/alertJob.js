const { loadHotspotRows, loadAirQualityWeatherRows, loadVolcanoRows } = require('./gold');
const { normalizeHotspots, normalizeAirQuality, normalizeVolcanoes } = require('./normalize');
const { sendTelegramMessage } = require('./telegram');
const { loadAlertState, saveAlertState } = require('./alertState');

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function readNumber(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
}

function readBoolean(name, fallback) {
  const raw = String(process.env[name] ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  return raw === 'true' || raw === '1' || raw === 'on' || raw === 'yes';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNumber(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '–';
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits }).format(number);
}

function formatWib(date = new Date()) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

function wibDateKey(date = new Date()) {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

function wibHour(date = new Date()) {
  return new Date(date.getTime() + WIB_OFFSET_MS).getUTCHours();
}

async function collectHotspotAlerts() {
  const minCount = readNumber('ALERT_HOTSPOT_MIN', 20);
  const criticalCount = readNumber('ALERT_HOTSPOT_CRITICAL', 40);
  const minFrp = readNumber('ALERT_FRP_MIN', 60);
  const lookbackDays = readNumber('ALERT_HOTSPOT_LOOKBACK_DAYS', 30);

  const rows = await loadHotspotRows(lookbackDays);
  const spots = normalizeHotspots(rows, { limit: 20000 }).filter(spot => spot.province);
  if (spots.length === 0) return { alerts: [], latestDate: null };

  const latestDate = spots.reduce(
    (max, spot) => (spot.acqDate && spot.acqDate > max ? spot.acqDate : max),
    ''
  );
  const latest = latestDate ? spots.filter(spot => spot.acqDate === latestDate) : spots;

  const byProvince = new Map();
  for (const spot of latest) {
    const entry = byProvince.get(spot.province) || {
      province: spot.province,
      count: 0,
      maxFrp: 0,
      highFrp: 0
    };
    const frp = Number(spot.frp) || 0;
    entry.count += 1;
    entry.maxFrp = Math.max(entry.maxFrp, frp);
    if (frp >= minFrp) entry.highFrp += 1;
    byProvince.set(spot.province, entry);
  }

  const alerts = [];
  for (const entry of byProvince.values()) {
    const triggered = entry.count >= minCount || entry.highFrp >= 3;
    if (!triggered) continue;

    alerts.push({
      key: `hotspot:${entry.province}`,
      type: 'hotspot',
      severity: entry.count >= criticalCount ? 'critical' : 'warning',
      title: `Titik panas — ${entry.province}`,
      detail: `${formatNumber(entry.count)} titik pada ${latestDate || 'data terakhir'} · FRP maks ${formatNumber(entry.maxFrp)} MW`,
      weight: entry.count
    });
  }

  return { alerts, latestDate };
}

async function collectAirQualityAlerts() {
  const warning = readNumber('ALERT_AQI_WARNING', 150);
  const critical = readNumber('ALERT_AQI_CRITICAL', 200);
  const rows = await loadAirQualityWeatherRows();
  const stations = normalizeAirQuality(rows);

  return stations
    .filter(station => Number(station.aqi) >= warning)
    .map(station => ({
      key: `aqi:${station.id}`,
      type: 'aqi',
      severity: Number(station.aqi) >= critical ? 'critical' : 'warning',
      title: `Kualitas udara — ${station.name}`,
      detail: `AQI ${formatNumber(station.aqi)} (${station.category}) · PM2.5 ${formatNumber(station.pollutants?.pm2_5?.value)} µg/m³`,
      weight: Number(station.aqi) || 0
    }));
}

async function collectVolcanoAlerts() {
  const minLevel = readNumber('ALERT_VOLCANO_LEVEL', 3);
  const rows = await loadVolcanoRows();
  const volcanoes = normalizeVolcanoes(rows);

  return volcanoes
    .filter(volcano => Number(volcano.level) >= minLevel)
    .map(volcano => ({
      key: `volcano:${volcano.id}`,
      type: 'volcano',
      severity: Number(volcano.level) >= 4 ? 'critical' : 'warning',
      title: `Gunung api — ${volcano.name}`,
      detail: `${volcano.activityLevel || `Level ${volcano.level}`}${volcano.province ? ` · ${volcano.province}` : ''}`,
      weight: Number(volcano.level) || 0
    }));
}

async function collectModelAlerts() {
  const base = String(process.env.ML_API_BASE_URL || '').replace(/\/+$/, '');
  if (!base) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(`${base}/api/risk/latest`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const payload = await response.json();
    const predictions = Array.isArray(payload.predictions)
      ? payload.predictions
      : (Array.isArray(payload.items) ? payload.items : []);

    return predictions
      .filter(item => item && (item.tier === 'SIAGA' || item.tier === 'WASPADA'))
      .map(item => ({
        key: `model:${item.province}`,
        type: 'model',
        severity: item.tier === 'SIAGA' ? 'critical' : 'warning',
        title: `Risiko model — ${item.province}`,
        detail: `${item.tier} · probabilitas ${(Number(item.risk_probability) * 100).toFixed(1)}%`,
        weight: Number(item.risk_probability) || 0
      }));
  } finally {
    clearTimeout(timer);
  }
}

const TYPE_ORDER = [
  { type: 'hotspot', icon: '🔥', label: 'Titik panas' },
  { type: 'aqi', icon: '💨', label: 'Kualitas udara' },
  { type: 'volcano', icon: '🌋', label: 'Gunung api' },
  { type: 'model', icon: '🤖', label: 'Risiko model' }
];

const RECOMMENDATIONS = {
  hotspot: {
    critical: 'Jangan membakar lahan, jauhi area berasap, dan laporkan titik api ke BPBD/112.',
    warning: 'Hindari pembakaran, pantau area sekitar, dan laporkan titik api baru.'
  },
  aqi: {
    critical: 'Hindari aktivitas luar, gunakan masker N95/KN95, dan tutup ventilasi.',
    warning: 'Kurangi aktivitas luar, gunakan masker, dan tutup ventilasi.'
  },
  volcano: {
    critical: 'Patuhi radius bahaya, siapkan masker, dan ikuti arahan PVMBG/BPBD.',
    warning: 'Siapkan masker, pantau informasi resmi, dan patuhi radius bahaya.'
  },
  model: {
    critical: 'Tingkatkan kewaspadaan, pantau informasi resmi, dan siapkan rencana evakuasi.',
    warning: 'Pantau kondisi lapangan dan ikuti informasi resmi.'
  }
};

function recommendationFor(type, items) {
  const level = items.some((item) => item.severity === 'critical')
    ? 'critical'
    : 'warning';
  return RECOMMENDATIONS[type]?.[level] || '';
}

function buildMessage(alerts, { digest, latestDate, baseUrl }) {
  const lines = [];
  lines.push('<b>GeoRisk — Peringatan Dini</b>');
  lines.push(`<i>${escapeHtml(formatWib(new Date()))} WIB</i>`);
  if (digest) lines.push('<i>Ringkasan harian</i>');
  lines.push('');

  const active = alerts.filter(Boolean);
  if (active.length === 0) {
    lines.push('Tidak ada peringatan baru. Kondisi terpantau dalam batas ambang.');
  } else {
    for (const group of TYPE_ORDER) {
      const items = active
        .filter(alert => alert.type === group.type)
        .sort((a, b) => {
          if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
          return b.weight - a.weight;
        });
      if (items.length === 0) continue;

      lines.push(`${group.icon} <b>${group.label}</b>`);
      for (const item of items.slice(0, 5)) {
        lines.push(`• <b>${escapeHtml(item.title)}</b> — ${escapeHtml(item.detail)}`);
      }
      if (items.length > 5) lines.push(`• … dan ${items.length - 5} lainnya`);

      const recommendation = recommendationFor(group.type, items);
      if (recommendation) {
        lines.push(`<i>Tindakan: ${escapeHtml(recommendation)}</i>`);
      }
      lines.push('');
    }
  }

  if (latestDate) lines.push(`<i>Data titik panas terakhir: ${escapeHtml(latestDate)}</i>`);
  const appUrl = String(baseUrl || '').trim();
  if (appUrl) lines.push(`Buka peta GeoRisk: ${escapeHtml(appUrl)}`);
  lines.push('<i>Informasi pendukung, bukan peringatan resmi BMKG, PVMBG, atau BPBD.</i>');

  return lines.join('\n');
}

function pruneState(state, activeKeys, digestKey) {
  for (const key of Object.keys(state)) {
    if (key.startsWith('digest:')) {
      if (key !== digestKey) {
        const date = key.slice('digest:'.length);
        if (date < wibDateKey(new Date(Date.now() - 7 * 86400000))) delete state[key];
      }
      continue;
    }
    if (!activeKeys.has(key)) delete state[key];
  }
}

async function runAlertJob(context = console) {
  const dryRun = readBoolean('TELEGRAM_DRY_RUN', false);
  const baseUrl = process.env.APP_BASE_URL || '';
  const now = new Date();
  const state = dryRun ? {} : await loadAlertState(context);

  const tasks = [
    ['hotspot', collectHotspotAlerts],
    ['aqi', collectAirQualityAlerts],
    ['volcano', collectVolcanoAlerts],
    ['model', collectModelAlerts]
  ];

  const alerts = [];
  let latestDate = null;

  for (const [name, task] of tasks) {
    try {
      const result = await task();
      if (Array.isArray(result)) {
        alerts.push(...result);
      } else {
        alerts.push(...(result.alerts || []));
        latestDate = result.latestDate || latestDate;
      }
    } catch (err) {
      context?.warn?.(`[telegram] ${name} gagal: ${err.message}`);
    }
  }

  const cooldownMs = readNumber('ALERT_COOLDOWN_HOURS', 6) * 3600000;
  const activeKeys = new Set(alerts.map(alert => alert.key));
  const fresh = alerts.filter(alert => {
    const lastSent = state[alert.key];
    if (!lastSent) return true;
    const last = new Date(lastSent).getTime();
    return !Number.isFinite(last) || Date.now() - last >= cooldownMs;
  });

  const digestEnabled = readBoolean('ALERT_DAILY_DIGEST', true);
  const digestHour = readNumber('ALERT_DIGEST_HOUR', 7);
  const digestKey = `digest:${wibDateKey(now)}`;
  const shouldDigest = digestEnabled && wibHour(now) === digestHour && !state[digestKey];

  if (fresh.length === 0 && !shouldDigest) {
    if (!dryRun) {
      pruneState(state, activeKeys, digestKey);
      await saveAlertState(state, context);
    }
    context?.log?.('[telegram] tidak ada alert baru');
    return { ok: true, sent: 0, digest: false, skipped: true };
  }

  const message = buildMessage(shouldDigest ? alerts : fresh, {
    digest: shouldDigest,
    latestDate,
    baseUrl
  });
  const result = await sendTelegramMessage(message, { dryRun, context });

  if (!dryRun) {
    for (const alert of fresh) state[alert.key] = now.toISOString();
    if (shouldDigest) state[digestKey] = now.toISOString();
    pruneState(state, activeKeys, digestKey);
    await saveAlertState(state, context);
  }

  context?.log?.(`[telegram] terkirim: ${fresh.length} alert, digest=${shouldDigest}`);
  return { ok: true, sent: fresh.length, digest: shouldDigest, skipped: result.skipped || false };
}

module.exports = { runAlertJob, buildMessage };
