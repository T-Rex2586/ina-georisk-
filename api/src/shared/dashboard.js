const {
  loadAirQualityWeatherRows,
  loadHotspotRows,
  loadNationalKpiRows,
  loadProvinceRiskRows,
  loadVolcanoRows
} = require('./gold');

const DEFAULT_HOTSPOT_DAYS = 14;

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toDateKey(value) {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

function provinceKey(value) {
  return value ? String(value).trim().toUpperCase() : '';
}

function isLatestReading(row) {
  const value = row?.is_latest_reading;
  return value === true || value === 1 || value === '1' || value === 'true';
}

function withProvinceKey(row) {
  return { ...row, ProvinceKey: provinceKey(row.province) };
}

function average(values) {
  let total = 0;
  let count = 0;
  for (const value of values) {
    const parsed = toNumber(value);
    if (parsed === null) continue;
    total += parsed;
    count += 1;
  }
  return count ? total / count : null;
}

function sumValues(values) {
  let total = 0;
  let count = 0;
  for (const value of values) {
    const parsed = toNumber(value);
    if (parsed === null) continue;
    total += parsed;
    count += 1;
  }
  return count ? total : null;
}

function maxValue(values) {
  let result = null;
  for (const value of values) {
    const parsed = toNumber(value);
    if (parsed === null) continue;
    if (result === null || parsed > result) result = parsed;
  }
  return result;
}

function groupRows(rows, keyFn) {
  const grouped = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (!key) continue;
    const entry = grouped.get(key);
    if (entry) entry.push(row);
    else grouped.set(key, [row]);
  }
  return [...grouped.values()];
}

function pickLatestPerProvince(rows) {
  const latest = new Map();
  for (const row of rows) {
    const key = provinceKey(row.province);
    if (!key) continue;
    const stamp = String(row.timestamp_utc || row.date || '');
    const current = latest.get(key);
    const currentStamp = current ? String(current.timestamp_utc || current.date || '') : '';
    if (!current || stamp > currentStamp) latest.set(key, row);
  }
  return [...latest.values()];
}

function pickLatestAirRows(rows) {
  const flagged = rows.filter(isLatestReading);
  const source = flagged.length ? flagged : pickLatestPerProvince(rows);
  return source
    .map(withProvinceKey)
    .sort((a, b) => String(a.province || '').localeCompare(String(b.province || '')));
}

function aggregateAirQualityDaily(rows) {
  return groupRows(rows, (row) => {
    const date = toDateKey(row.date || row.timestamp_utc);
    const key = provinceKey(row.province);
    return date && key ? `${key}|${date}` : '';
  })
    .map((group) => {
      const first = group[0];
      return {
        province: first.province,
        ProvinceKey: provinceKey(first.province),
        date: toDateKey(first.date || first.timestamp_utc),
        pm2_5: average(group.map((row) => row.pm2_5)),
        pm10: average(group.map((row) => row.pm10)),
        carbon_monoxide: average(group.map((row) => row.carbon_monoxide)),
        nitrogen_dioxide: average(group.map((row) => row.nitrogen_dioxide)),
        sulphur_dioxide: average(group.map((row) => row.sulphur_dioxide)),
        ozone: average(group.map((row) => row.ozone)),
        us_aqi: maxValue(group.map((row) => row.us_aqi))
      };
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        String(a.province || '').localeCompare(String(b.province || ''))
    );
}

function aggregateWeatherDaily(rows) {
  return groupRows(rows, (row) => {
    const date = toDateKey(row.date || row.timestamp_utc);
    const key = provinceKey(row.province);
    return date && key ? `${key}|${date}` : '';
  })
    .map((group) => {
      const first = group[0];
      return {
        province: first.province,
        ProvinceKey: provinceKey(first.province),
        date: toDateKey(first.date || first.timestamp_utc),
        pm2_5: average(group.map((row) => row.pm2_5)),
        temperature_2m: average(group.map((row) => row.temperature_2m)),
        relative_humidity_2m: average(group.map((row) => row.relative_humidity_2m)),
        wind_speed_10m: average(group.map((row) => row.wind_speed_10m)),
        precipitation: sumValues(group.map((row) => row.precipitation)),
        us_aqi: maxValue(group.map((row) => row.us_aqi))
      };
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        String(a.province || '').localeCompare(String(b.province || ''))
    );
}

function buildProvinceRows(riskRows, airRows) {
  const provinces = new Map();
  for (const row of [...riskRows, ...airRows]) {
    const key = provinceKey(row.province);
    if (!key) continue;
    const current =
      provinces.get(key) || {
        ProvinceKey: key,
        province: row.province,
        latitude: null,
        longitude: null
      };
    const latitude = toNumber(row.latitude);
    const longitude = toNumber(row.longitude);
    if (latitude !== null && (current.latitude === null || latitude > current.latitude)) {
      current.latitude = latitude;
    }
    if (longitude !== null && (current.longitude === null || longitude > current.longitude)) {
      current.longitude = longitude;
    }
    provinces.set(key, current);
  }
  return [...provinces.values()].sort((a, b) =>
    String(a.province || '').localeCompare(String(b.province || ''))
  );
}

function buildDateRange(nationalRows, riskRows, airRows) {
  const dates = [
    ...nationalRows.map((row) => toDateKey(row.date)),
    ...riskRows.map((row) => toDateKey(row.date)),
    ...airRows.map((row) => toDateKey(row.date || row.timestamp_utc))
  ]
    .filter(Boolean)
    .sort();
  return [
    {
      minDate: dates.length ? dates[0] : null,
      maxDate: dates.length ? dates[dates.length - 1] : null
    }
  ];
}

function countBy(rows, field) {
  const counts = new Map();
  for (const row of rows) {
    const value = row[field];
    if (value === null || value === undefined || value === '') continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => String(a).localeCompare(String(b)))
    .map(([value, count]) => ({ [field]: value, count }));
}

function sortByProvinceThenDate(rows) {
  return [...rows].sort(
    (a, b) =>
      String(a.province || '').localeCompare(String(b.province || '')) ||
      toDateKey(a.date).localeCompare(toDateKey(b.date))
  );
}

async function loadGoldDashboardRows() {
  const hotspotDays = Math.max(
    1,
    Math.min(366, Number(process.env.DASHBOARD_HOTSPOT_DAYS || DEFAULT_HOTSPOT_DAYS))
  );

  const [nationalRaw, riskRaw, airRaw, volcanoRaw, hotspotRaw] = await Promise.all([
    loadNationalKpiRows(),
    loadProvinceRiskRows(),
    loadAirQualityWeatherRows(),
    loadVolcanoRows(),
    loadHotspotRows(hotspotDays)
  ]);

  const nationalRows = [...nationalRaw]
    .filter((row) => row && row.date)
    .sort((a, b) => toDateKey(a.date).localeCompare(toDateKey(b.date)));
  const kpiRows = [...nationalRows].reverse().slice(0, 2);

  const riskRows = riskRaw.map(withProvinceKey);
  const airRows = airRaw.map(withProvinceKey);

  const riskDates = riskRows
    .map((row) => toDateKey(row.date))
    .filter(Boolean)
    .sort();
  const latestRiskDate = riskDates.length ? riskDates[riskDates.length - 1] : null;

  const provinceLatestRows = latestRiskDate
    ? riskRows
        .filter((row) => toDateKey(row.date) === latestRiskDate)
        .sort(
          (a, b) =>
            (toNumber(b.composite_risk_score) ?? 0) -
            (toNumber(a.composite_risk_score) ?? 0)
        )
    : [];
  const provinceHeatmapRows = sortByProvinceThenDate(riskRows);
  const riskDistRows = countBy(provinceLatestRows, 'risk_level');

  const pollutantRows = pickLatestAirRows(airRows);
  const aqiDistRows = countBy(pollutantRows, 'aqi_category');
  const pollutantDailyRows = aggregateAirQualityDaily(airRows);
  const weatherRows = aggregateWeatherDaily(airRows);

  const provinceRows = buildProvinceRows(riskRows, airRows);
  const dateRows = buildDateRange(nationalRows, riskRows, airRows);
  const latestRows = [{ latestDate: latestRiskDate }];
  const volcanoRows = [...volcanoRaw].sort((a, b) =>
    String(a.volcano_name || '').localeCompare(String(b.volcano_name || ''))
  );
  const hotspotRows = [...hotspotRaw].sort((a, b) =>
    String(b.ingested_at_utc || '').localeCompare(String(a.ingested_at_utc || ''))
  );

  return {
    kpiRows,
    nationalRows,
    provinceLatestRows,
    provinceHeatmapRows,
    riskDistRows,
    aqiDistRows,
    pollutantRows,
    pollutantDailyRows,
    weatherRows,
    provinceRows,
    dateRows,
    latestRows,
    volcanoRows,
    hotspotRows
  };
}

module.exports = { loadGoldDashboardRows };
