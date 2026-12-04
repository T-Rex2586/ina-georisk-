export const FEATURE_GROUPS = [
  {
    id: 'hotspot',
    label: 'Hotspot & FRP',
    keys: [
      'n_night',
      'n_satellite',
      'frp_mean',
      'frp_max',
      'frp_p95',
      'brightness_mean',
      'confidence_max',
      'confidence_mean',
      'hour_of_max_frp',
      'hotspot_lag1',
      'hotspot_lag3',
      'frp_lag1'
    ]
  },
  {
    id: 'scar',
    label: 'Area terbakar',
    keys: [
      'scar_pixels',
      'scar_area_km2',
      'scar_pixels_cum',
      'scar_area_km2_cum',
      'scar_pixels_30d',
      'days_since_scar'
    ]
  },
  {
    id: 'weather',
    label: 'Cuaca',
    keys: [
      'temp_max',
      'temp_min',
      'rh_mean',
      'precip_sum',
      'precip_3d',
      'precip_7d',
      'dry_days_7d',
      'wind_speed_max',
      'wind_direction_mean',
      'pressure_mean'
    ]
  },
  {
    id: 'air',
    label: 'Kualitas udara',
    keys: ['pm25_max', 'pm10_mean', 'co_mean', 'us_aqi_max']
  },
  {
    id: 'time',
    label: 'Fitur waktu & lanjutan',
    keys: ['hour_sin', 'hour_cos']
  }
];

export const FEATURE_UNITS = {
  n_night: 'titik',
  n_satellite: 'titik',
  frp_mean: 'MW',
  frp_max: 'MW',
  frp_p95: 'MW',
  brightness_mean: 'K',
  confidence_max: '%',
  confidence_mean: '%',
  hour_of_max_frp: 'jam',
  hour_sin: '',
  hour_cos: '',
  scar_pixels: 'piksel',
  scar_area_km2: 'km²',
  scar_pixels_cum: 'piksel',
  scar_area_km2_cum: 'km²',
  scar_pixels_30d: 'piksel',
  days_since_scar: 'hari',
  temp_max: '°C',
  temp_min: '°C',
  rh_mean: '%',
  precip_sum: 'mm',
  precip_3d: 'mm',
  precip_7d: 'mm',
  dry_days_7d: 'hari',
  wind_speed_max: 'm/s',
  wind_direction_mean: '°',
  pressure_mean: 'hPa',
  pm25_max: 'µg/m³',
  pm10_mean: 'µg/m³',
  co_mean: 'µg/m³',
  us_aqi_max: 'AQI',
  hotspot_lag1: 'titik',
  hotspot_lag3: 'titik',
  frp_lag1: 'MW'
};

export const FEATURE_STEPS = {
  frp_mean: 0.1,
  frp_max: 0.1,
  frp_p95: 0.1,
  brightness_mean: 0.1,
  scar_area_km2: 0.1,
  scar_area_km2_cum: 0.1,
  temp_max: 0.1,
  temp_min: 0.1,
  precip_sum: 0.1,
  precip_3d: 0.1,
  precip_7d: 0.1,
  wind_speed_max: 0.1,
  pressure_mean: 0.1,
  pm25_max: 0.1,
  pm10_mean: 0.1,
  co_mean: 0.1,
  hour_sin: 0.001,
  hour_cos: 0.001
};

export function featureUnit(key) {
  return FEATURE_UNITS[key] || '';
}

export function featureStep(key) {
  return FEATURE_STEPS[key] ?? 1;
}

export function featureGroupKeys(features = []) {
  const available = new Set(features);
  const groups = FEATURE_GROUPS.map((group) => ({
    ...group,
    keys: group.keys.filter((key) => available.has(key))
  })).filter((group) => group.keys.length > 0);

  const covered = new Set(groups.flatMap((group) => group.keys));
  const remaining = features.filter((key) => !covered.has(key));
  if (remaining.length > 0) {
    groups.push({ id: 'other', label: 'Lainnya', keys: remaining });
  }
  return groups;
}
