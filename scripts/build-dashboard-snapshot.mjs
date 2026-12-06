import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const outPath = resolve(root, 'public/dashboard-snapshot.json');
const useFixture = process.argv.includes('--fixture');
const apiUrl = process.env.DASHBOARD_API_URL || 'http://localhost:7071/api/dashboard';

const CITIES = [
  { location: 'Banjarmasin', province: 'Kalimantan Selatan', latitude: -3.3186, longitude: 114.5944, basePm25: 58 },
  { location: 'Jakarta', province: 'DKI Jakarta', latitude: -6.2088, longitude: 106.8456, basePm25: 82 },
  { location: 'Makassar', province: 'Sulawesi Selatan', latitude: -5.1477, longitude: 119.4327, basePm25: 54 },
  { location: 'Manado', province: 'Sulawesi Utara', latitude: 1.4748, longitude: 124.8421, basePm25: 38 },
  { location: 'Palangka Raya', province: 'Kalimantan Tengah', latitude: -2.208, longitude: 113.9165, basePm25: 64 },
  { location: 'Palembang', province: 'Sumatera Selatan', latitude: -2.9761, longitude: 104.7754, basePm25: 74 },
  { location: 'Pekanbaru', province: 'Riau', latitude: 0.5071, longitude: 101.4478, basePm25: 92 },
  { location: 'Pontianak', province: 'Kalimantan Barat', latitude: -0.0263, longitude: 109.3425, basePm25: 49 },
  { location: 'Surabaya', province: 'Jawa Timur', latitude: -7.2575, longitude: 112.7521, basePm25: 68 },
  { location: 'Yogyakarta', province: 'DI Yogyakarta', latitude: -7.7956, longitude: 110.3695, basePm25: 43 }
];

const DATES = [
  '2026-11-24',
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
  '2026-11-28',
  '2026-11-29',
  '2026-11-30'
];

const AQI_CATEGORIES = ['Baik', 'Sedang', 'Tidak Sehat (Sensitif)', 'Tidak Sehat'];

function round(value, digits = 0) {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
}

function aqiCategory(aqi) {
  if (!Number.isFinite(Number(aqi))) return null;
  if (aqi <= 50) return 'Baik';
  if (aqi <= 100) return 'Sedang';
  if (aqi <= 150) return 'Tidak Sehat (Sensitif)';
  return 'Tidak Sehat';
}

function riskLevel(score) {
  if (score < 40) return 'Rendah';
  if (score < 70) return 'Sedang';
  return 'Tinggi';
}

function locationKey(city) {
  return `${city.location.toUpperCase()}|${city.province.toUpperCase()}`;
}

function buildFixture() {
  const heatmap = [];
  const weatherScatter = [];
  const nationalTrend = [];

  const latestRiskRows = [];
  const latestPollutants = [];
  const dailyPollutants = [];

  for (let dayIndex = 0; dayIndex < DATES.length; dayIndex += 1) {
    const date = DATES[dayIndex];
    let pm25Sum = 0;
    let maxAqi = 0;
    let unhealthy = 0;
    let tempSum = 0;
    let precipSum = 0;
    let hotspotSum = 0;
    let highIntensity = 0;
    let frpSum = 0;

    for (let cityIndex = 0; cityIndex < CITIES.length; cityIndex += 1) {
      const city = CITIES[cityIndex];
      const wave = Math.sin((dayIndex + cityIndex * 0.7) * 0.9);
      const pm25 = round(city.basePm25 + wave * 12 + ((dayIndex * 3 + cityIndex * 5) % 11), 1);
      const pm10 = round(pm25 * 1.55 + 12 + (cityIndex % 4) * 3, 1);
      const co = round(280 + pm25 * 2.1 + (cityIndex % 3) * 40, 1);
      const no2 = round(18 + pm25 * 0.35 + (dayIndex % 4) * 2, 1);
      const so2 = round(8 + pm25 * 0.12 + (cityIndex % 5) * 1.5, 1);
      const o3 = round(38 + pm25 * 0.55 + (dayIndex % 3) * 4, 1);
      const usAqi = round(pm25 * 2.05 + (cityIndex % 4) * 3, 0);
      const category = aqiCategory(usAqi);
      const tempMax = round(30.5 + Math.sin((dayIndex + cityIndex) * 0.5) * 2.2, 1);
      const humidityMin = round(52 + (cityIndex % 5) * 3 + (dayIndex % 3), 0);
      const precip = round(((cityIndex + dayIndex) % 4) * 1.8, 1);
      const windSpeedMax = round(3.2 + ((cityIndex + dayIndex) % 5) * 0.9, 1);
      const windDirectionMean = round((cityIndex * 37 + dayIndex * 11) % 360, 0);
      const dryDays3d = (cityIndex + dayIndex) % 3;
      const pm25_3dAvg = round(pm25 * 0.94 + (cityIndex % 3), 1);
      const hotspotCount = (cityIndex * 2 + dayIndex * 3) % 14;
      const frp = round(hotspotCount * 12.5 + (cityIndex % 4) * 4, 1);
      const burnedScarTiles = (cityIndex + dayIndex) % 3;
      const fireRisk = round(18 + ((cityIndex * 6 + dayIndex * 4) % 55) + hotspotCount * 1.2, 1);
      const airRisk = round(Math.min(100, usAqi * 0.55 + (cityIndex % 3) * 4), 1);
      const composite = round(fireRisk * 0.58 + airRisk * 0.42, 1);
      const risk = riskLevel(composite);

      heatmap.push({
        date,
        location: city.location,
        province: city.province,
        pm25Max: pm25,
        pm25_3dAvg,
        usAqiMax: usAqi,
        hotspotCount50km: hotspotCount,
        frpSum50km: frp,
        mcdBurnedScarTilesCount: burnedScarTiles,
        fireRiskScore: fireRisk,
        airQualityRiskScore: airRisk,
        compositeRiskScore: composite,
        riskLevel: risk
      });

      dailyPollutants.push({
        location: city.location,
        province: city.province,
        date,
        pm25,
        pm10,
        co,
        no2,
        so2,
        o3,
        usAqi,
        aqiCategory: category
      });

      weatherScatter.push({
        location: city.location,
        date,
        pm25,
        temperature: tempMax,
        humidity: humidityMin,
        windSpeed: windSpeedMax,
        precipitation: precip,
        usAqi,
        aqiCategory: category
      });

      if (dayIndex === DATES.length - 1) {
        latestRiskRows.push({
          date,
          location: city.location,
          province: city.province,
          latitude: city.latitude,
          longitude: city.longitude,
          tempMax,
          humidityMin,
          precipSum: precip,
          dryDays3d,
          windSpeedMax,
          windDirectionMean,
          pm25Max: pm25,
          pm25_3dAvg,
          usAqiMax: usAqi,
          hotspotCount50km: hotspotCount,
          frpSum50km: frp,
          mcdBurnedScarTilesCount: burnedScarTiles,
          fireRiskScore: fireRisk,
          airQualityRiskScore: airRisk,
          compositeRiskScore: composite,
          riskLevel: risk
        });

        latestPollutants.push({
          location: city.location,
          province: city.province,
          pm25,
          pm10,
          co,
          no2,
          so2,
          o3,
          usAqi,
          aqiCategory: category
        });
      }

      pm25Sum += pm25;
      maxAqi = Math.max(maxAqi, usAqi);
      if (usAqi > 100) unhealthy += 1;
      tempSum += tempMax;
      precipSum += precip;
      hotspotSum += hotspotCount;
      if (hotspotCount >= 8) highIntensity += hotspotCount;
      frpSum += frp;
    }

    const nationalAvgPm25 = round(pm25Sum / CITIES.length, 1);
    const nationalAvgTemp = round(tempSum / CITIES.length, 1);
    const totalFrp = round(frpSum, 1);
    const previous = nationalTrend[nationalTrend.length - 1];
    const hotspotDodChange = previous ? hotspotSum - previous.totalHotspots : 0;
    const windowTotals = nationalTrend.slice(-6).map((row) => row.totalHotspots);
    const movingAverage = round(
      (windowTotals.reduce((sum, value) => sum + value, 0) + hotspotSum) / (windowTotals.length + 1),
      1
    );

    nationalTrend.push({
      date,
      nationalAvgPm25,
      nationalMaxAqi: maxAqi,
      citiesUnhealthyAqiCount: unhealthy,
      nationalAvgTemp,
      nationalTotalPrecip: round(precipSum, 1),
      totalHotspots: hotspotSum,
      highIntensityHotspots: highIntensity,
      totalFrp,
      avgFrp: round(totalFrp / Math.max(1, hotspotSum), 1),
      hotspotsInBurnedScarTile: Math.round(hotspotSum * 0.18),
      pctHotspotsInBurnedScar: 18,
      hotspots7dMovingAvg: movingAverage,
      hotspotDodChange
    });
  }

  latestRiskRows.sort((a, b) => b.compositeRiskScore - a.compositeRiskScore);

  const riskDistribution = ['Rendah', 'Sedang', 'Tinggi'].map((level) => ({
    riskLevel: level,
    count: latestRiskRows.filter((row) => row.riskLevel === level).length
  }));

  const aqiDistribution = AQI_CATEGORIES.map((category) => ({
    aqiCategory: category,
    count: latestPollutants.filter((row) => row.aqiCategory === category).length
  })).filter((row) => row.count > 0);

  const latestDate = DATES[DATES.length - 1];
  const latestKpi = nationalTrend[nationalTrend.length - 1];
  const previousKpi = nationalTrend[nationalTrend.length - 2] || null;

  return {
    source: 'fixture',
    generatedAt: new Date().toISOString(),
    meta: {
      dateRange: { min: DATES[0], max: latestDate },
      latestDate,
      locations: CITIES.map((city) => ({
        locationKey: locationKey(city),
        location: city.location,
        province: city.province,
        latitude: city.latitude,
        longitude: city.longitude
      })),
      riskLevels: ['Rendah', 'Sedang', 'Tinggi'],
      aqiCategories: AQI_CATEGORIES
    },
    kpi: {
      latest: latestKpi,
      previous: previousKpi
    },
    nationalTrend,
    cityRiskLatest: latestRiskRows,
    cityRiskHeatmap: heatmap,
    riskDistribution,
    aqiDistribution,
    pollutants: latestPollutants,
    pollutantsDaily: dailyPollutants,
    weatherScatter
  };
}

async function fetchLiveSnapshot() {
  const url = new URL(apiUrl);
  if (!url.searchParams.has('refresh')) {
    url.searchParams.set('refresh', '1');
  }
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`Dashboard API returned ${response.status}`);
  }
  const payload = await response.json();
  return {
    ...payload,
    source: 'snapshot',
    generatedAt: new Date().toISOString()
  };
}

async function main() {
  const payload = useFixture ? buildFixture() : await fetchLiveSnapshot();
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${outPath} (source: ${payload.source})`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
