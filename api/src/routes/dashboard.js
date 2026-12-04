const { app } = require('@azure/functions');
const { query } = require('../db.js');
const { getQuery, json, ok, serverError, toDateString, toIsoString, toNumber } = require('../http.js');
const { loadGoldDashboardRows } = require('../shared/dashboard.js');
const { authorize } = require('../shared/swaAuth.js');

const CACHE_TTL_MS = 60_000;
let cache = { at: 0, payload: null };

function aqiCategoryFromAqi(value) {
  const aqi = Number(value);
  if (!Number.isFinite(aqi)) return null;
  if (aqi <= 50) return 'Baik';
  if (aqi <= 100) return 'Sedang';
  if (aqi <= 150) return 'Tidak Sehat (Sensitif)';
  return 'Tidak Sehat';
}

function parseLevelRank(level) {
  const match = String(level || '').match(/Level\s+(IV|III|II|I)\b/i);
  if (!match) return null;
  return { IV: 4, III: 3, II: 2, I: 1 }[match[1].toUpperCase()] ?? null;
}

function mapKpi(row) {
  if (!row) return null;
  return {
    date: toDateString(row.date),
    nationalAvgPm25: toNumber(row.national_avg_pm25),
    nationalMaxAqi: toNumber(row.national_max_aqi),
    citiesUnhealthyAqiCount: toNumber(row.provinces_unhealthy_aqi_count),
    nationalAvgTemp: toNumber(row.national_avg_temp),
    nationalTotalPrecip: toNumber(row.national_total_precip),
    totalHotspots: toNumber(row.total_hotspots),
    highIntensityHotspots: toNumber(row.high_intensity_hotspots),
    totalFrp: toNumber(row.total_frp),
    avgFrp: toNumber(row.avg_frp),
    hotspotsInBurnedScarTile: toNumber(row.hotspots_in_burned_scar_tile),
    pctHotspotsInBurnedScar: toNumber(row.pct_hotspots_in_burned_scar),
    hotspots7dMovingAvg: toNumber(row.hotspots_7d_moving_avg),
    hotspotDodChange: toNumber(row.hotspot_dod_change)
  };
}

function mapProvinceRisk(row) {
  return {
    date: toDateString(row.date),
    province: row.province,
    provinceKey: row.ProvinceKey,
    latitude: toNumber(row.latitude),
    longitude: toNumber(row.longitude),
    tempMax: toNumber(row.temp_max),
    humidityMin: toNumber(row.humidity_min),
    precipSum: toNumber(row.precip_sum),
    dryDays3d: toNumber(row.dry_days_3d),
    windSpeedMax: toNumber(row.wind_speed_max),
    windDirectionMean: toNumber(row.wind_direction_mean),
    pm25Max: toNumber(row.pm2_5_max),
    pm25_3dAvg: toNumber(row.pm2_5_3d_avg),
    usAqiMax: toNumber(row.us_aqi_max),
    hotspotCount50km: toNumber(row.hotspot_count_50km),
    frpSum50km: toNumber(row.frp_sum_50km),
    mcdBurnedScarTilesCount: toNumber(row.mcd_burned_scar_tiles_count),
    fireRiskScore: toNumber(row.fire_risk_score),
    airQualityRiskScore: toNumber(row.air_quality_risk_score),
    compositeRiskScore: toNumber(row.composite_risk_score),
    riskLevel: row.risk_level
  };
}

function mapPollutant(row) {
  return {
    province: row.province,
    provinceKey: row.ProvinceKey,
    latitude: toNumber(row.latitude),
    longitude: toNumber(row.longitude),
    date: toDateString(row.date),
    pm25: toNumber(row.pm2_5),
    pm10: toNumber(row.pm10),
    co: toNumber(row.carbon_monoxide),
    no2: toNumber(row.nitrogen_dioxide),
    so2: toNumber(row.sulphur_dioxide),
    o3: toNumber(row.ozone),
    usAqi: toNumber(row.us_aqi),
    aqiCategory: row.aqi_category
  };
}

function mapPollutantDaily(row) {
  return {
    province: row.province,
    date: toDateString(row.date),
    pm25: toNumber(row.pm2_5),
    pm10: toNumber(row.pm10),
    co: toNumber(row.carbon_monoxide),
    no2: toNumber(row.nitrogen_dioxide),
    so2: toNumber(row.sulphur_dioxide),
    o3: toNumber(row.ozone),
    usAqi: toNumber(row.us_aqi),
    aqiCategory: aqiCategoryFromAqi(row.us_aqi)
  };
}

function mapWeather(row) {
  return {
    province: row.province,
    date: toDateString(row.date),
    pm25: toNumber(row.pm2_5),
    temperature: toNumber(row.temperature_2m),
    humidity: toNumber(row.relative_humidity_2m),
    windSpeed: toNumber(row.wind_speed_10m),
    precipitation: toNumber(row.precipitation),
    usAqi: toNumber(row.us_aqi),
    aqiCategory: aqiCategoryFromAqi(row.us_aqi)
  };
}

function mapVolcano(row) {
  const levelRank = parseLevelRank(row.activity_level);
  return {
    volcanoName: row.volcano_name,
    province: row.province,
    activityLevel: row.activity_level,
    levelRank,
    isHighAlert: levelRank !== null ? levelRank >= 3 : false,
    detailUrl: row.detail_url,
    scrapedAtUtc: toIsoString(row.scraped_at_utc),
    runSlot: row.run_slot,
    latitude: toNumber(row.latitude),
    longitude: toNumber(row.longitude),
    scrapedDate: toDateString(row.scraped_date)
  };
}

function mapHotspot(row) {
  const ingestedAt = toIsoString(row.ingested_at_utc);
  const runSlot = row.run_slot || null;
  const runDate = runSlot
    ? runSlot.slice(0, 10).replaceAll('/', '-')
    : toDateString(row.ingested_at_utc);

  return {
    sensor: row.sensor,
    latitude: toNumber(row.latitude),
    longitude: toNumber(row.longitude),
    brightness: toNumber(row.brightness),
    acqTime: row.acq_time,
    satellite: row.satellite,
    instrument: row.instrument,
    confidence: toNumber(row.confidence),
    frp: toNumber(row.frp),
    daynight: row.daynight,
    ingestedAtUtc: ingestedAt,
    runSlot,
    runDate,
    date: runDate || toDateString(row.ingested_at_utc),
    mcdTileId: row.mcd_tile_id,
    mcdLatestStart: toIsoString(row.mcd_latest_start),
    inBurnedScarTile: Boolean(row.in_burned_scar_tile),
    fireIntensityClass: row.fire_intensity_class,
    latGrid: toNumber(row.lat_grid),
    lonGrid: toNumber(row.lon_grid)
  };
}

function buildVolcanoSummary(items) {
  const map = new Map();

  items.forEach((item) => {
    const key = item.activityLevel || 'Tidak diketahui';
    if (!map.has(key)) {
      map.set(key, {
        activityLevel: key,
        levelRank: item.levelRank,
        count: 0,
        highAlertCount: 0
      });
    }
    const entry = map.get(key);
    entry.count += 1;
    if (item.isHighAlert) entry.highAlertCount += 1;
  });

  return [...map.values()].sort(
    (a, b) => (a.levelRank ?? 99) - (b.levelRank ?? 99)
  );
}

const KPI_COLUMNS = `
  [date],
  national_avg_pm25,
  national_max_aqi,
  provinces_unhealthy_aqi_count,
  national_avg_temp,
  national_total_precip,
  total_hotspots,
  high_intensity_hotspots,
  total_frp,
  avg_frp,
  hotspots_in_burned_scar_tile,
  pct_hotspots_in_burned_scar,
  hotspots_7d_moving_avg,
  hotspot_dod_change
`;

const PROVINCE_RISK_COLUMNS = `
  f.[date], f.province, f.latitude, f.longitude,
  f.temp_max, f.humidity_min, f.precip_sum, f.dry_days_3d,
  f.wind_speed_max, f.wind_direction_mean,
  f.pm2_5_max, f.pm2_5_3d_avg, f.us_aqi_max,
  f.hotspot_count_50km, f.frp_sum_50km, f.mcd_burned_scar_tiles_count,
  f.fire_risk_score, f.air_quality_risk_score, f.composite_risk_score,
  f.risk_level, f.ProvinceKey
`;

async function loadSynapseRows() {
  const [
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
  ] = await Promise.all([
    query(
      `SELECT TOP 2 ${KPI_COLUMNS}
       FROM dbo.fact_daily_national_kpi
       ORDER BY DateKey DESC`
    ),
    query(
      `SELECT ${KPI_COLUMNS}
       FROM dbo.fact_daily_national_kpi
       ORDER BY DateKey ASC`
    ),
    query(
      `SELECT ${PROVINCE_RISK_COLUMNS}
       FROM dbo.fact_province_risk_scorecard AS f
       WHERE f.DateKey = (SELECT MAX(DateKey) FROM dbo.fact_province_risk_scorecard)
       ORDER BY f.composite_risk_score DESC`
    ),
    query(
      `SELECT ${PROVINCE_RISK_COLUMNS}
       FROM dbo.fact_province_risk_scorecard AS f
       ORDER BY f.province, f.[date]`
    ),
    query(
      `SELECT risk_level, COUNT(*) AS [count]
       FROM dbo.fact_province_risk_scorecard
       WHERE DateKey = (SELECT MAX(DateKey) FROM dbo.fact_province_risk_scorecard)
       GROUP BY risk_level
       ORDER BY risk_level`
    ),
    query(
      `SELECT aqi_category, COUNT(*) AS [count]
       FROM dbo.fact_province_air_quality_weather
       WHERE is_latest_reading = 1
       GROUP BY aqi_category
       ORDER BY aqi_category`
    ),
    query(
      `SELECT province, ProvinceKey, latitude, longitude,
              pm2_5, pm10, carbon_monoxide, nitrogen_dioxide,
              sulphur_dioxide, ozone, us_aqi, aqi_category, [date]
       FROM dbo.fact_province_air_quality_weather
       WHERE is_latest_reading = 1
       ORDER BY province`
    ),
    query(
      `SELECT province, [date],
              AVG(pm2_5) AS pm2_5,
              AVG(pm10) AS pm10,
              AVG(carbon_monoxide) AS carbon_monoxide,
              AVG(nitrogen_dioxide) AS nitrogen_dioxide,
              AVG(sulphur_dioxide) AS sulphur_dioxide,
              AVG(ozone) AS ozone,
              MAX(us_aqi) AS us_aqi
       FROM dbo.fact_province_air_quality_weather
       GROUP BY province, [date]
       ORDER BY [date], province`
    ),
    query(
      `SELECT province, [date],
              AVG(pm2_5) AS pm2_5,
              AVG(temperature_2m) AS temperature_2m,
              AVG(relative_humidity_2m) AS relative_humidity_2m,
              AVG(wind_speed_10m) AS wind_speed_10m,
              SUM(precipitation) AS precipitation,
              MAX(us_aqi) AS us_aqi
       FROM dbo.fact_province_air_quality_weather
       GROUP BY province, [date]
       ORDER BY [date], province`
    ),
    query(
      `SELECT ProvinceKey, province, latitude, longitude
       FROM dbo.dim_province
       ORDER BY province`
    ),
    query('SELECT MIN(DateKey) AS minDate, MAX(DateKey) AS maxDate FROM dbo.dim_date'),
    query('SELECT MAX(DateKey) AS latestDate FROM dbo.fact_province_risk_scorecard'),
    query(
      `SELECT volcano_name, province, activity_level, detail_url,
              scraped_at_utc, run_slot, latitude, longitude, scraped_date
       FROM dbo.vw_volcano_status
       ORDER BY volcano_name`
    ),
    query(
      `SELECT sensor, latitude, longitude, brightness, acq_time, satellite,
              instrument, confidence, frp, daynight, ingested_at_utc, run_slot,
              mcd_tile_id, mcd_latest_start, in_burned_scar_tile,
              fire_intensity_class, lat_grid, lon_grid
       FROM dbo.vw_fire_hotspots
       ORDER BY ingested_at_utc DESC`
    )
  ]);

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

async function dashboardHandler(request) {
  const access = authorize(request, ['pemerintah', 'admin']);
  if (!access.ok) return json(access.status, { error: access.error });

  try {
      const forceRefresh = getQuery(request, 'refresh') === '1';
      if (!forceRefresh && cache.payload && Date.now() - cache.at < CACHE_TTL_MS) {
        return ok(cache.payload);
      }

      const rows =
        (process.env.DASHBOARD_SOURCE || 'gold').toLowerCase() === 'synapse'
          ? await loadSynapseRows()
          : await loadGoldDashboardRows();
      const {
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
      } = rows;

      const provinceRiskLatest = provinceLatestRows.map(mapProvinceRisk);
      const provinceRiskHeatmap = provinceHeatmapRows.map(mapProvinceRisk);
      const pollutants = pollutantRows.map(mapPollutant);
      const riskLevels = [
        ...new Set(provinceRiskLatest.map((row) => row.riskLevel).filter(Boolean))
      ].sort();
      const aqiCategories = [
        ...new Set(pollutants.map((row) => row.aqiCategory).filter(Boolean))
      ].sort();
      const volcanoItems = volcanoRows.map(mapVolcano);
      const volcanoSummary = buildVolcanoSummary(volcanoItems);
      const volcanoLastUpdated = volcanoItems.reduce((latest, item) => {
        if (!item.scrapedAtUtc) return latest;
        if (!latest || item.scrapedAtUtc > latest) return item.scrapedAtUtc;
        return latest;
      }, null);

      const payload = {
        source: 'live',
        generatedAt: new Date().toISOString(),
        meta: {
          dateRange: {
            min: toDateString(dateRows[0]?.minDate),
            max: toDateString(dateRows[0]?.maxDate)
          },
          latestDate: toDateString(latestRows[0]?.latestDate),
          provinces: provinceRows.map((row) => ({
            provinceKey: row.ProvinceKey,
            province: row.province,
            latitude: toNumber(row.latitude),
            longitude: toNumber(row.longitude)
          })),
          riskLevels,
          aqiCategories,
          activityLevels: volcanoSummary.map((row) => row.activityLevel)
        },
        kpi: {
          latest: mapKpi(kpiRows[0]),
          previous: mapKpi(kpiRows[1])
        },
        nationalTrend: nationalRows.map(mapKpi),
        provinceRiskLatest,
        provinceRiskHeatmap,
        riskDistribution: riskDistRows.map((row) => ({
          riskLevel: row.risk_level,
          count: toNumber(row.count)
        })),
        aqiDistribution: aqiDistRows.map((row) => ({
          aqiCategory: row.aqi_category,
          count: toNumber(row.count)
        })),
        pollutants,
        pollutantsDaily: pollutantDailyRows.map(mapPollutantDaily),
        weatherScatter: weatherRows.map(mapWeather),
        volcano: {
          lastUpdated: volcanoLastUpdated,
          items: volcanoItems,
          summary: volcanoSummary
        },
        hotspots: hotspotRows.map(mapHotspot)
      };

      cache = { at: Date.now(), payload };
      return ok(payload);
  } catch (error) {
    return serverError(error);
  }
}

app.http('dashboard', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'dashboard',
  handler: dashboardHandler
});

module.exports = { dashboardHandler };

