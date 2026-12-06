export const FEATURE_LABELS = {
  n_night: 'Hotspot malam',
  n_satellite: 'Hotspot dari satelit',
  frp_mean: 'Rata-rata kekuatan api (FRP)',
  frp_max: 'Kekuatan api maksimum (FRP)',
  frp_p95: 'Kekuatan api ekstrem (FRP p95)',
  brightness_mean: 'Kecerahan api rata-rata',
  confidence_max: 'Keyakinan deteksi maksimum',
  confidence_mean: 'Keyakinan deteksi rata-rata',
  hour_of_max_frp: 'Jam kekuatan api tertinggi',
  hour_sin: 'Pola waktu',
  hour_cos: 'Pola waktu',
  scar_pixels: 'Area terbakar (piksel)',
  scar_area_km2: 'Luas area terbakar (km²)',
  scar_pixels_cum: 'Akumulasi area terbakar (piksel)',
  scar_area_km2_cum: 'Akumulasi luas area terbakar (km²)',
  scar_pixels_30d: 'Area terbakar 30 hari',
  days_since_scar: 'Hari sejak area terbakar terakhir',
  temp_max: 'Suhu maksimum',
  temp_min: 'Suhu minimum',
  rh_mean: 'Kelembapan rata-rata',
  precip_sum: 'Curah hujan',
  wind_speed_max: 'Kecepatan angin maksimum',
  wind_direction_mean: 'Arah angin rata-rata',
  pressure_mean: 'Tekanan udara rata-rata',
  pm25_max: 'PM2.5 maksimum',
  pm10_mean: 'PM10 rata-rata',
  co_mean: 'CO rata-rata',
  us_aqi_max: 'AQI maksimum',
  hotspot_lag1: 'Hotspot hari sebelumnya',
  hotspot_lag3: 'Hotspot 3 hari sebelumnya',
  frp_lag1: 'Kekuatan api hari sebelumnya',
  precip_3d: 'Curah hujan 3 hari',
  precip_7d: 'Curah hujan 7 hari',
  dry_days_7d: 'Hari kering 7 hari'
};

export const HORIZON_LABEL = 'D0–D2 (3 hari)';

export function featureLabel(key) {
  if (!key) return 'Fitur';
  const raw = String(key);
  if (FEATURE_LABELS[raw]) return FEATURE_LABELS[raw];
  return raw
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function horizonLabel(value, days) {
  const text = String(value || '').toLowerCase();
  if (text === 'd0-d2' || text === 'd0–d2') return HORIZON_LABEL;
  const count = Number(days);
  if (Number.isFinite(count) && count > 0) {
    return `D0–D${count - 1} (${count} hari)`;
  }
  return value || HORIZON_LABEL;
}
