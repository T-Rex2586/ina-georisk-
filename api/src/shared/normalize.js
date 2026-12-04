const { provinceForPoint } = require('./provinceLookup');

const AQI_CATEGORIES = [
  { min: 0, max: 50, label: 'Baik', color: '#10b981', textColor: '#ffffff', desc: 'Kualitas udara sangat sehat, risiko minimal bagi kesehatan.' },
  { min: 51, max: 100, label: 'Sedang', color: '#38bdf8', textColor: '#ffffff', desc: 'Kualitas udara dapat diterima bagi sebagian besar orang.' },
  { min: 101, max: 150, label: 'Tidak Sehat (Sensitif)', color: '#fbbf24', textColor: '#000000', desc: 'Kelompok rentan (anak, lansia, asma) kurangi aktivitas luar.' },
  { min: 151, max: 200, label: 'Tidak Sehat', color: '#f97316', textColor: '#ffffff', desc: 'Semua orang berisiko mengalami efek kesehatan, gunakan masker N95.' },
  { min: 201, max: 300, label: 'Sangat Tidak Sehat', color: '#ef4444', textColor: '#ffffff', desc: 'Peringatan bahaya kesehatan; hindari aktivitas di luar ruangan.' },
  { min: 301, max: 500, label: 'Berbahaya', color: '#881337', textColor: '#ffffff', desc: 'Kondisi darurat kesehatan lingkungan; seluruh populasi terdampak.' }
];

// Kategori ISPU mengikuti Permen LHK No. 14 Tahun 2020.
const ISPU_CATEGORIES = [
  { min: 0, max: 50, label: 'Baik', color: '#10b981', textColor: '#ffffff', desc: 'Kualitas udara baik; aman untuk aktivitas di luar ruangan.' },
  { min: 51, max: 100, label: 'Sedang', color: '#38bdf8', textColor: '#ffffff', desc: 'Kualitas udara sedang; kelompok sensitif tetap waspada.' },
  { min: 101, max: 200, label: 'Tidak Sehat', color: '#fbbf24', textColor: '#000000', desc: 'Kualitas udara tidak sehat; kurangi aktivitas luar dan gunakan masker.' },
  { min: 201, max: 300, label: 'Sangat Tidak Sehat', color: '#ef4444', textColor: '#ffffff', desc: 'Sangat tidak sehat; hindari aktivitas di luar ruangan.' },
  { min: 301, max: 500, label: 'Berbahaya', color: '#881337', textColor: '#ffffff', desc: 'Berbahaya; tetap di dalam ruangan dan ikuti arahan resmi.' }
];

// Breakpoint konsentrasi ISPU (µg/m³) -> indeks 0-500.
const ISPU_BREAKPOINTS = {
  pm2_5: [[0, 15.5, 0, 50], [15.6, 55.4, 51, 100], [55.5, 150.4, 101, 200], [150.5, 250.4, 201, 300], [250.5, 500, 301, 500]],
  pm10: [[0, 50, 0, 50], [51, 150, 51, 100], [151, 350, 101, 200], [351, 420, 201, 300], [421, 500, 301, 500]],
  so2: [[0, 52, 0, 50], [53, 180, 51, 100], [181, 400, 101, 200], [401, 800, 201, 300], [801, 1200, 301, 500]],
  co: [[0, 4000, 0, 50], [4001, 8000, 51, 100], [8001, 15000, 101, 200], [15001, 30000, 201, 300], [30001, 45000, 301, 500]],
  o3: [[0, 120, 0, 50], [121, 235, 51, 100], [236, 400, 101, 200], [401, 800, 201, 300], [801, 1000, 301, 500]],
  no2: [[0, 80, 0, 50], [81, 200, 51, 100], [201, 1130, 101, 200], [1131, 2260, 201, 300], [2261, 3000, 301, 500]]
};

const POLLUTANT_LABELS = {
  pm2_5: 'PM2.5',
  pm10: 'PM10',
  so2: 'SO2',
  co: 'CO',
  o3: 'O3',
  no2: 'NO2'
};

const POLLUTANT_FIELDS = {
  pm2_5: 'pm2_5',
  pm10: 'pm10',
  so2: 'sulphur_dioxide',
  co: 'carbon_monoxide',
  o3: 'ozone',
  no2: 'nitrogen_dioxide'
};

function toNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round1(value) {
  return Number(toNumber(value, 0).toFixed(1));
}

function epochToMs(value) {
  const abs = Math.abs(value);
  if (abs >= 1e17) return value / 1e6;
  if (abs >= 1e14) return value / 1e3;
  if (abs >= 1e11) return value;
  return value * 1000;
}

function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  if (typeof value === 'bigint') {
    return new Date(epochToMs(Number(value)));
  }

  if (typeof value === 'number') {
    if (Math.abs(value) < 100000) {
      return new Date(Date.UTC(1970, 0, 1) + value * 86400000);
    }
    return new Date(epochToMs(value));
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) return new Date(epochToMs(numeric));
    return null;
  }

  return null;
}

function toIso(value) {
  const date = toDate(value);
  return date ? date.toISOString() : null;
}

function toDateKey(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const date = toDate(value);
  return date ? date.toISOString().slice(0, 10) : '';
}

function toWibTime(date) {
  if (!date) return '';
  return new Date(date.getTime() + 7 * 3600 * 1000).toISOString().slice(11, 16);
}

function formatAcqTime(value) {
  if (value === null || value === undefined || value === '') return '00:00';
  const text = String(value).trim();
  if (/^\d{1,4}$/.test(text)) {
    const padded = text.padStart(4, '0');
    return `${padded.slice(0, 2)}:${padded.slice(2)}`;
  }
  if (/^\d{1,2}:\d{2}/.test(text)) return text.slice(0, 5);
  return text;
}

function slugify(value) {
  const slug = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'lokasi';
}

function getAqiCategory(aqi) {
  for (const category of AQI_CATEGORIES) {
    if (aqi >= category.min && aqi <= category.max) return category;
  }
  return AQI_CATEGORIES[AQI_CATEGORIES.length - 1];
}

function getIspuCategory(ispu) {
  if (!Number.isFinite(Number(ispu))) return null;
  for (const category of ISPU_CATEGORIES) {
    if (ispu >= category.min && ispu <= category.max) return category;
  }
  return ISPU_CATEGORIES[ISPU_CATEGORIES.length - 1];
}

function ispuSubIndex(value, bands) {
  const x = Number(value);
  if (!Number.isFinite(x) || x < 0) return null;

  for (const [x0, x1, i0, i1] of bands) {
    if (x <= x1) {
      const clamped = Math.max(x, x0);
      return Math.round(((i1 - i0) / (x1 - x0)) * (clamped - x0) + i0);
    }
  }

  return 500;
}

function calculateIspu(row) {
  const subIndices = {};
  let ispu = null;
  let dominantPollutant = null;

  for (const key of Object.keys(ISPU_BREAKPOINTS)) {
    const subIndex = ispuSubIndex(row[POLLUTANT_FIELDS[key]], ISPU_BREAKPOINTS[key]);
    if (subIndex === null) continue;
    subIndices[key] = subIndex;
    if (ispu === null || subIndex > ispu) {
      ispu = subIndex;
      dominantPollutant = POLLUTANT_LABELS[key];
    }
  }

  const category = getIspuCategory(ispu);
  return {
    ispu,
    subIndices,
    dominantPollutant,
    category
  };
}

function degreesToCardinal(degrees) {
  const directions = [
    { name: 'Utara', deg: 0 },
    { name: 'Timur Laut', deg: 45 },
    { name: 'Timur', deg: 90 },
    { name: 'Tenggara', deg: 135 },
    { name: 'Selatan', deg: 180 },
    { name: 'Barat Daya', deg: 225 },
    { name: 'Barat', deg: 270 },
    { name: 'Barat Laut', deg: 315 },
    { name: 'Utara', deg: 360 }
  ];

  const normalized = ((degrees % 360) + 360) % 360;
  let closest = directions[0];
  let minDiff = 360;

  for (const direction of directions) {
    const diff = Math.abs(normalized - direction.deg);
    if (diff < minDiff) {
      minDiff = diff;
      closest = direction;
    }
  }
  return closest.name;
}

function detectIsland(lat, lon) {
  if (lon >= 95 && lon <= 106.5 && lat >= -6.0 && lat <= 6.0) return 'Sumatera';
  if (lon >= 105 && lon <= 116 && lat >= -9.0 && lat <= -5.5) return 'Jawa';
  if (lon >= 108.5 && lon <= 119.5 && lat >= -4.5 && lat <= 4.5) return 'Kalimantan';
  if (lon >= 118.5 && lon <= 125.5 && lat >= -6.0 && lat <= 2.5) return 'Sulawesi';
  if (lon >= 114.5 && lon <= 125 && lat >= -11.0 && lat <= -8.0) return 'Bali & Nusa Tenggara';
  if (lon >= 124.5 && lon <= 132 && lat >= -8.5 && lat <= 3.0) return 'Maluku';
  if (lon >= 130 && lon <= 141.5 && lat >= -9.5 && lat <= 1.0) return 'Papua';
  return 'Lainnya';
}

function regionName(row) {
  return row.province || row.location || row.name || '';
}

function groupByRegion(rows) {
  const byRegion = new Map();
  for (const row of rows) {
    const name = regionName(row);
    if (!name) continue;
    const entry = byRegion.get(name) || {
      name,
      lat: toNumber(row.latitude, NaN),
      lon: toNumber(row.longitude, NaN),
      rows: []
    };
    entry.rows.push(row);
    byRegion.set(name, entry);
  }
  return byRegion;
}

function sortedTimedRows(rows) {
  return rows
    .map(row => ({ row, date: toDate(row.timestamp_utc) }))
    .filter(item => item.date)
    .sort((a, b) => a.date - b.date);
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const FORECAST_TOLERANCE_MS = 30 * 60 * 1000;
const MAX_HISTORICAL_GAP_MS = 90 * 60 * 1000;

function wibDateKey(date) {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Pilih satu baris waktu untuk satu provinsi.
 * - Tanpa `date`: jam terdekat dengan sekarang (bukan baris terakhir prakiraan).
 * - Dengan `date`: tanggal WIB terpilih, jam yang sama dengan jam sekarang.
 */
function selectTimedRow(timed, { date = null, now = Date.now() } = {}) {
  if (!timed.length) return null;

  if (date) {
    const dayRows = timed.filter(item => wibDateKey(item.date) === date);
    if (!dayRows.length) return null;

    const wibHour = new Date(now + WIB_OFFSET_MS).getUTCHours();
    const [year, month, dayOfMonth] = date.split('-').map(Number);
    const target = Date.UTC(year, month - 1, dayOfMonth, wibHour - 7);

    let best = dayRows[0];
    let bestDiff = Infinity;
    for (const item of dayRows) {
      const diff = Math.abs(item.date.getTime() - target);
      if (diff < bestDiff) {
        best = item;
        bestDiff = diff;
      }
    }

    return bestDiff <= MAX_HISTORICAL_GAP_MS
      ? { item: best, index: timed.indexOf(best), isHistorical: true }
      : null;
  }

  let index = 0;
  for (let i = 0; i < timed.length; i += 1) {
    if (timed[i].date.getTime() <= now + FORECAST_TOLERANCE_MS) index = i;
    else break;
  }

  return { item: timed[index], index, isHistorical: false };
}

function normalizeAirQuality(rows, { date = null } = {}) {
  const stations = [];
  const now = Date.now();
  const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : null;

  for (const entry of groupByRegion(rows).values()) {
    const timed = sortedTimedRows(entry.rows);
    const picked = selectTimedRow(timed, { date: requestedDate, now });
    if (!picked) continue;

    const current = picked.item;
    const latest = current.row;
    const aqi = Math.round(toNumber(latest.us_aqi, 0));
    const category = getAqiCategory(aqi);
    const ispuResult = calculateIspu(latest);
    const ispuCategory = ispuResult.category;
    const historyStart = Math.max(0, picked.index - 23);
    const history = timed.slice(historyStart, picked.index + 1).map(item => ({
      time: toWibTime(item.date),
      aqi: Math.round(toNumber(item.row.us_aqi, 0)),
      pm2_5: toNumber(item.row.pm2_5, 0)
    }));

    stations.push({
      id: slugify(entry.name),
      name: entry.name,
      province: entry.name,
      lat: Number.isFinite(entry.lat) ? entry.lat : toNumber(latest.latitude, 0),
      lon: Number.isFinite(entry.lon) ? entry.lon : toNumber(latest.longitude, 0),
      isCapital: /jakarta/i.test(entry.name),
      timestamp: current.date.toISOString(),
      requestedDate,
      isHistorical: Boolean(requestedDate),
      isForecast: current.date.getTime() > now + FORECAST_TOLERANCE_MS,
      ageHours: Math.round(((now - current.date.getTime()) / 3600000) * 10) / 10,
      aqi,
      category: category.label,
      categoryDesc: category.desc,
      color: category.color,
      textColor: category.textColor,
      ispu: ispuResult.ispu,
      ispuCategory: ispuCategory ? ispuCategory.label : null,
      ispuCategoryDesc: ispuCategory ? ispuCategory.desc : null,
      ispuColor: ispuCategory ? ispuCategory.color : null,
      ispuTextColor: ispuCategory ? ispuCategory.textColor : null,
      dominantPollutant: ispuResult.dominantPollutant,
      ispuSubIndices: ispuResult.subIndices,
      ispuBasis: 'hourly-calculated',
      ispuMethod: 'Permen LHK No. 14 Tahun 2020',
      pollutants: {
        pm2_5: { value: round1(latest.pm2_5), unit: 'μg/m³', label: 'PM2.5' },
        pm10: { value: round1(latest.pm10), unit: 'μg/m³', label: 'PM10' },
        co: { value: round1(latest.carbon_monoxide), unit: 'μg/m³', label: 'CO' },
        no2: { value: round1(latest.nitrogen_dioxide), unit: 'μg/m³', label: 'NO2' },
        so2: { value: round1(latest.sulphur_dioxide), unit: 'μg/m³', label: 'SO2' },
        o3: { value: round1(latest.ozone), unit: 'μg/m³', label: 'O3' }
      },
      history,
      source: 'Azure Gold · Open-Meteo/CAMS (model)'
    });
  }

  return stations.sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeWind(rows, { date = null } = {}) {
  const stations = [];
  const now = Date.now();
  const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : null;

  for (const entry of groupByRegion(rows).values()) {
    const timed = sortedTimedRows(entry.rows);
    const picked = selectTimedRow(timed, { date: requestedDate, now });
    if (!picked) continue;

    const row = picked.item.row;
    const direction = Math.round(toNumber(row.wind_direction_10m, 0));

    stations.push({
      id: `w_${slugify(entry.name)}`,
      name: entry.name,
      province: entry.name,
      lat: toNumber(row.latitude, 0),
      lon: toNumber(row.longitude, 0),
      speedKmH: Number(toNumber(row.wind_speed_10m, 0).toFixed(1)),
      directionDeg: direction,
      cardinalDirection: degreesToCardinal(direction),
      temperatureC: Number(toNumber(row.temperature_2m, 0).toFixed(1)),
      humidityPct: Math.round(toNumber(row.relative_humidity_2m, 0)),
      time: picked.item.date.toISOString(),
      timestamp: picked.item.date.toISOString(),
      requestedDate,
      isHistorical: Boolean(requestedDate),
      source: 'Azure Gold (dashboard_air_quality_weather)'
    });
  }

  return stations.sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeWeatherProvinces(rows, { date = null } = {}) {
  const provinces = [];
  const now = Date.now();
  const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : null;

  for (const entry of groupByRegion(rows).values()) {
    const timed = sortedTimedRows(entry.rows);
    const picked = selectTimedRow(timed, { date: requestedDate, now });
    if (!picked) continue;

    const latest = picked.item;
    const row = latest.row;
    const temp = Math.round(toNumber(row.temperature_2m, 0));
    const humidity = Math.round(toNumber(row.relative_humidity_2m, 0));
    const windSpeed = Math.round(toNumber(row.wind_speed_10m, 0));
    const windDirection = Math.round(toNumber(row.wind_direction_10m, 0));

    const hourly = timed.slice(Math.max(0, picked.index - 23), picked.index + 1).map(item => {
      const r = item.row;
      const hourTemp = Math.round(toNumber(r.temperature_2m, 0));
      const hourHumidity = Math.round(toNumber(r.relative_humidity_2m, 0));
      const hourWind = Math.round(toNumber(r.wind_speed_10m, 0));
      return {
        time: toWibTime(item.date),
        rawTime: item.date.toISOString(),
        temp: hourTemp,
        feelsLike: hourTemp,
        humidity: hourHumidity,
        pop: 0,
        precipMm: Number(toNumber(r.precipitation, 0).toFixed(1)),
        windSpeed: hourWind,
        uvIndex: 0,
        weatherCode: null,
        weatherLabel: 'Azure Gold',
        weatherColor: '#38bdf8',
        weatherIcon: 'CloudSun'
      };
    });

    provinces.push({
      id: slugify(entry.name),
      name: entry.name,
      province: entry.name,
      lat: Number.isFinite(entry.lat) ? entry.lat : toNumber(row.latitude, 0),
      lon: Number.isFinite(entry.lon) ? entry.lon : toNumber(row.longitude, 0),
      timestamp: latest.date.toISOString(),
      requestedDate,
      isHistorical: Boolean(requestedDate),
      location: {
        name: entry.name,
        lat: Number.isFinite(entry.lat) ? entry.lat : toNumber(row.latitude, 0),
        lon: Number.isFinite(entry.lon) ? entry.lon : toNumber(row.longitude, 0),
        elevation: 0
      },
      current: {
        temp,
        feelsLike: temp,
        humidity,
        pressure: Math.round(toNumber(row.surface_pressure, 0)),
        cloudCover: 0,
        windSpeed,
        windGusts: windSpeed,
        windDirection,
        precipitation: Number(toNumber(row.precipitation, 0).toFixed(1)),
        weatherCode: null,
        weatherLabel: 'Azure Gold',
        weatherDesc: 'Observasi cuaca dari Azure Gold',
        weatherColor: '#38bdf8',
        weatherIcon: 'CloudSun',
        isDay: true
      },
      hourly,
      daily: [],
      hazards: [],
      source: 'Azure Gold (dashboard_air_quality_weather)'
    });
  }

  return provinces.sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeHotspots(rows, { limit = 5000 } = {}) {
  const now = Date.now();
  const hotspots = [];

  for (const row of rows) {
    if (hotspots.length >= limit) break;

    const lat = toNumber(row.latitude, NaN);
    const lon = toNumber(row.longitude, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const acqDate = toDate(row.acq_date);
    const acqDateKey = toDateKey(row.acq_date) || toDateKey(acqDate);
    const daysAgo = acqDate ? Math.max(0, Math.floor((now - acqDate.getTime()) / 86400000)) : 0;

    const sensorRaw = String(row.sensor || row.instrument || '').toUpperCase();
    const sensor = sensorRaw.includes('VIIRS')
      ? 'VIIRS'
      : sensorRaw.includes('MODIS')
        ? 'MODIS'
        : (row.bright_ti4 !== undefined ? 'VIIRS' : 'MODIS');

    hotspots.push({
      id: `gold_${hotspots.length}`,
      lat,
      lon,
      frp: round1(toNumber(row.frp, 10)),
      brightness: round1(toNumber(row.brightness, 320)),
      confidence: String(row.confidence ?? 'nominal').toLowerCase(),
      acqDate: acqDateKey,
      acqTime: formatAcqTime(row.acq_time),
      satellite: row.satellite || (sensor === 'VIIRS' ? 'Suomi-NPP' : 'Terra/Aqua'),
      sensor,
      province: provinceForPoint(lat, lon),
      island: detectIsland(lat, lon),
      daysAgo,
      intensityClass: row.fire_intensity_class || null,
      inBurnedScar: row.in_burned_scar_tile === true || row.in_burned_scar_tile === 'true'
    });
  }

  return hotspots;
}

function levelFromText(text) {
  const value = String(text || '').toUpperCase();
  if (/IV|AWAS/.test(value)) return 4;
  if (/III|SIAGA/.test(value)) return 3;
  if (/II|WASPADA/.test(value)) return 2;
  if (/I\b|NORMAL/.test(value)) return 1;
  return 0;
}

function pickNumber(row, keys, fallback = null) {
  for (const key of keys) {
    const value = toNumber(row[key], NaN);
    if (Number.isFinite(value)) return value;
  }
  return fallback;
}

function normalizeVolcanoes(rows) {
  return rows
    .filter(row => row && row.volcano_name)
    .map((row, index) => {
      const level = Math.round(toNumber(row.level_rank, 0)) || levelFromText(row.activity_level);
      const activity = row.activity_level || '';
      const lat = pickNumber(row, ['latitude', 'lat', 'volcano_latitude']);
      const lon = pickNumber(row, ['longitude', 'lon', 'volcano_longitude']);
      const hasCoords = lat !== null && lon !== null;

      return {
        id: slugify(row.volcano_name) || `volcano_${index}`,
        name: row.volcano_name,
        province: row.province || '',
        level,
        statusText: activity,
        activityLevel: activity,
        isHighAlert: row.is_high_alert === true || row.is_high_alert === 'true' || level >= 3,
        detailUrl: row.detail_url || null,
        updatedAt: toIso(row.scraped_at_utc),
        lat: hasCoords ? lat : null,
        lon: hasCoords ? lon : null,
        elevation: pickNumber(row, ['elevation', 'elevation_m', 'height_m'], null),
        lastEruption: row.last_eruption || row.lastEruption || null,
        ashColumnMeters: pickNumber(row, ['ash_column_meters', 'ash_column_height'], null),
        dangerRadiusKm: pickNumber(row, ['danger_radius_km', 'danger_radius'], null),
        currentAshDirection: row.current_ash_direction || null,
        currentAshDirectionDeg: pickNumber(row, ['current_ash_direction_deg', 'ash_direction_deg'], null),
        activitySummary: row.activity_summary || null,
        recommendation: row.recommendation || null,
        source: 'Azure Gold (dashboard_volcano_status)'
      };
    })
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
}

function latestByRegion(rows, dateKey = 'date') {
  const map = new Map();
  for (const row of rows) {
    const name = regionName(row);
    if (!name) continue;
    const date = toDate(row[dateKey]);
    const current = map.get(name);
    if (!current || !date || (current.date && date > current.date)) {
      map.set(name, { row, date });
    }
  }
  return [...map.values()];
}

function normalizeProvinceRisk(rows) {
  return latestByRegion(rows, 'date')
    .map(({ row, date }) => ({
      province: regionName(row),
      lat: toNumber(row.latitude, 0),
      lon: toNumber(row.longitude, 0),
      date: date ? date.toISOString().slice(0, 10) : toDateKey(row.date),
      fireRiskScore: round1(row.fire_risk_score),
      airQualityRiskScore: round1(row.air_quality_risk_score),
      compositeRiskScore: round1(row.composite_risk_score),
      riskLevel: row.risk_level || '-',
      hotspotCount50km: Math.round(toNumber(row.hotspot_count_50km, 0)),
      frpSum50km: round1(row.frp_sum_50km),
      usAqiMax: Math.round(toNumber(row.us_aqi_max, 0)),
      tempMax: round1(row.temp_max),
      humidityMin: round1(row.humidity_min),
      precipSum: round1(row.precip_sum),
      windSpeedMax: round1(row.wind_speed_max),
      windDirectionMean: round1(row.wind_direction_mean),
      pm25Max: round1(row.pm2_5_max),
      source: 'Azure Gold (analytics_province_risk_scorecard)'
    }))
    .sort((a, b) => b.compositeRiskScore - a.compositeRiskScore);
}

function normalizeNationalKpi(rows) {
  return rows
    .map(row => ({
      date: toDateKey(row.date),
      totalHotspots: Math.round(toNumber(row.total_hotspots, 0)),
      highIntensityHotspots: Math.round(toNumber(row.high_intensity_hotspots, 0)),
      totalFrp: round1(row.total_frp),
      avgFrp: round1(row.avg_frp),
      hotspotsInBurnedScarTile: Math.round(toNumber(row.hotspots_in_burned_scar_tile, 0)),
      pctHotspotsInBurnedScar: round1(row.pct_hotspots_in_burned_scar),
      nationalAvgPm25: round1(row.national_avg_pm25),
      nationalMaxAqi: Math.round(toNumber(row.national_max_aqi, 0)),
      provincesUnhealthyAqiCount: Math.round(
        toNumber(row.provinces_unhealthy_aqi_count ?? row.cities_unhealthy_aqi_count, 0)
      ),
      nationalAvgTemp: round1(row.national_avg_temp),
      nationalTotalPrecip: round1(row.national_total_precip),
      hotspots7dMovingAvg: round1(row.hotspots_7d_moving_avg),
      hotspotDodChange: Math.round(toNumber(row.hotspot_dod_change, 0))
    }))
    .filter(row => row.date)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function normalizeVolcanoSummary(rows) {
  return rows
    .map(row => ({
      activityLevel: row.activity_level || '',
      levelRank: Math.round(toNumber(row.level_rank, 0)),
      province: row.province || '',
      volcanoCount: Math.round(toNumber(row.volcano_count, 0)),
      highAlertCount: Math.round(toNumber(row.high_alert_count, 0)),
      volcanoList: row.volcano_list || '',
      lastUpdated: toIso(row.last_updated_utc),
      source: 'Azure Gold (analytics_volcano_summary)'
    }))
    .sort((a, b) => b.levelRank - a.levelRank || b.volcanoCount - a.volcanoCount);
}

function normalizeHotspotGrid(rows, { limit = 3000 } = {}) {
  return rows
    .slice(0, limit)
    .map(row => ({
      year: Math.round(toNumber(row.year, 0)),
      month: Math.round(toNumber(row.month, 0)),
      latGrid: round1(row.lat_grid),
      lonGrid: round1(row.lon_grid),
      hotspotCount: Math.round(toNumber(row.hotspot_count, 0)),
      totalFrp: round1(row.total_frp),
      maxFrp: round1(row.max_frp),
      highIntensityCount: Math.round(toNumber(row.high_intensity_count, 0)),
      activeFireDays: Math.round(toNumber(row.active_fire_days, 0)),
      inBurnedScar: row.in_burned_scar_tile === true || row.in_burned_scar_tile === 'true',
      source: 'Azure Gold (analytics_spatial_hotspot_grid)'
    }));
}

function normalizeMlFeatures(rows) {
  return latestByRegion(rows, 'date')
    .map(({ row, date }) => ({
      province: regionName(row),
      lat: toNumber(row.latitude, 0),
      lon: toNumber(row.longitude, 0),
      date: date ? date.toISOString().slice(0, 10) : toDateKey(row.date),
      tempMean: round1(row.temp_mean),
      tempMax: round1(row.temp_max),
      humidityMean: round1(row.humidity_mean),
      humidityMin: round1(row.humidity_min),
      precipSum: round1(row.precip_sum),
      windSpeedMean: round1(row.wind_speed_mean),
      pm25Mean: round1(row.pm2_5_mean),
      usAqiMax: Math.round(toNumber(row.us_aqi_max, 0)),
      hotspotCount50km: Math.round(toNumber(row.hotspot_count_50km, 0)),
      frpSum50km: round1(row.frp_sum_50km),
      dryDays3d: Math.round(toNumber(row.dry_days_3d, 0)),
      hasHotspotToday: Math.round(toNumber(row.has_hotspot_today, 0)),
      targetFireRiskNextDay: row.target_fire_risk_next_day === null || row.target_fire_risk_next_day === undefined
        ? null
        : Math.round(toNumber(row.target_fire_risk_next_day, 0)),
      source: 'Azure Gold (ml_karhutla_features)'
    }))
    .sort((a, b) => a.province.localeCompare(b.province));
}

module.exports = {
  AQI_CATEGORIES,
  ISPU_CATEGORIES,
  toNumber,
  toDate,
  toIso,
  toDateKey,
  formatAcqTime,
  slugify,
  getAqiCategory,
  getIspuCategory,
  calculateIspu,
  degreesToCardinal,
  detectIsland,
  normalizeAirQuality,
  normalizeWind,
  normalizeWeatherProvinces,
  normalizeHotspots,
  normalizeVolcanoes,
  normalizeProvinceRisk,
  normalizeNationalKpi,
  normalizeVolcanoSummary,
  normalizeHotspotGrid,
  normalizeMlFeatures
};
