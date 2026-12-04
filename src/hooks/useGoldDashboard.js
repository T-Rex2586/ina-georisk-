import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadGoldDashboard } from '../services/goldApi';

const DEFAULT_FILTERS = { from: '', to: '', province: 'all' };

function inRange(date, from, to) {
  if (!date) return false;
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

function sortByDate(rows) {
  return [...rows].sort((a, b) => {
    if (a.date === b.date) return 0;
    return a.date < b.date ? -1 : 1;
  });
}

function pickPair(rows, date) {
  const sorted = sortByDate(rows);
  let latest = null;
  let previous = null;

  for (const row of sorted) {
    if (!date || row.date <= date) {
      previous = latest;
      latest = row;
    } else {
      break;
    }
  }

  return { latest, previous };
}

function pickLatest(rows, date) {
  return pickPair(rows, date).latest;
}

function toProvinceKpi(riskRow, pollutantRow, previousRiskRow) {
  if (!riskRow && !pollutantRow) return null;

  const usAqi = pollutantRow?.usAqi ?? riskRow?.usAqiMax ?? null;
  const pm25 = pollutantRow?.pm25 ?? riskRow?.pm25Max ?? null;
  const hotspot = riskRow?.hotspotCount50km ?? null;
  const previousHotspot = previousRiskRow?.hotspotCount50km ?? null;

  return {
    date: riskRow?.date || pollutantRow?.date || null,
    nationalAvgPm25: pm25,
    nationalMaxAqi: usAqi,
    citiesUnhealthyAqiCount: usAqi !== null && usAqi > 100 ? 1 : 0,
    totalHotspots: hotspot,
    highIntensityHotspots: null,
    totalFrp: riskRow?.frpSum50km ?? null,
    avgFrp: null,
    hotspotDodChange:
      hotspot !== null && previousHotspot !== null ? hotspot - previousHotspot : 0,
    aqiCategory: pollutantRow?.aqiCategory ?? null,
    pm25Max: riskRow?.pm25Max ?? null,
    usAqiMax: usAqi
  };
}

function countByRisk(rows) {
  return ['Rendah', 'Sedang', 'Tinggi'].map((riskLevel) => ({
    riskLevel,
    count: rows.filter((row) => row.riskLevel === riskLevel).length
  }));
}

function countByAqi(rows) {
  const counts = {};
  rows.forEach((row) => {
    if (row.aqiCategory) {
      counts[row.aqiCategory] = (counts[row.aqiCategory] || 0) + 1;
    }
  });
  return Object.entries(counts).map(([aqiCategory, count]) => ({
    aqiCategory,
    count
  }));
}

function buildProvinceTrend(riskRows, pollutantRows, from, to) {
  const dates = [
    ...new Set([
      ...riskRows.map((row) => row.date),
      ...pollutantRows.map((row) => row.date)
    ])
  ]
    .filter((date) => inRange(date, from, to))
    .sort();

  return dates.map((date) => {
    const risk = riskRows.find((row) => row.date === date) || {};
    const air = pollutantRows.find((row) => row.date === date) || {};
    return {
      date,
      nationalAvgPm25: air.pm25 ?? risk.pm25Max ?? null,
      nationalMaxAqi: air.usAqi ?? risk.usAqiMax ?? null,
      totalHotspots: risk.hotspotCount50km ?? null
    };
  });
}

function computeVolcanoSummary(items) {
  const map = new Map();

  items.forEach((item) => {
    const key = item.activityLevel || 'Tidak diketahui';
    if (!map.has(key)) {
      map.set(key, {
        activityLevel: key,
        levelRank: item.levelRank ?? null,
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

function nearestProvince(lat, lon, provinces) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  let best = null;
  let bestDistance = Infinity;

  provinces.forEach((province) => {
    const provinceLat = Number(province.latitude);
    const provinceLon = Number(province.longitude);
    if (!Number.isFinite(provinceLat) || !Number.isFinite(provinceLon)) return;

    const deltaLat = lat - provinceLat;
    const deltaLon = (lon - provinceLon) * Math.cos((lat * Math.PI) / 180);
    const distance = deltaLat * deltaLat + deltaLon * deltaLon;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = province.province;
    }
  });

  return best;
}

function buildHotspotSummary(hotspots) {
  const intensityClasses = ['Rendah', 'Sedang', 'Tinggi'];
  const byDateMap = new Map();

  hotspots.forEach((hotspot) => {
    const key = hotspot.date || hotspot.runDate || 'unknown';
    if (!byDateMap.has(key)) {
      byDateMap.set(key, {
        date: key,
        Rendah: 0,
        Sedang: 0,
        Tinggi: 0,
        total: 0
      });
    }
    const entry = byDateMap.get(key);
    entry.total += 1;
    if (intensityClasses.includes(hotspot.fireIntensityClass)) {
      entry[hotspot.fireIntensityClass] += 1;
    }
  });

  const byDate = [...byDateMap.values()].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const latestRun = hotspots.reduce((latest, hotspot) => {
    const value = hotspot.ingestedAtUtc || hotspot.runSlot || null;
    if (!value) return latest;
    if (!latest || value > latest) return value;
    return latest;
  }, null);

  const latestDate = byDate.length ? byDate[byDate.length - 1].date : null;
  const dod =
    byDate.length >= 2
      ? byDate[byDate.length - 1].total - byDate[byDate.length - 2].total
      : 0;

  return {
    total: hotspots.length,
    highIntensity: hotspots.filter(
      (hotspot) => hotspot.fireIntensityClass === 'Tinggi'
    ).length,
    frp50: hotspots.filter((hotspot) => Number(hotspot.frp) >= 50).length,
    burnedScar: hotspots.filter((hotspot) => hotspot.inBurnedScarTile).length,
    totalFrp: hotspots.reduce(
      (sum, hotspot) => sum + (Number(hotspot.frp) || 0),
      0
    ),
    byIntensity: intensityClasses.map((intensityClass) => ({
      intensityClass,
      count: hotspots.filter(
        (hotspot) => hotspot.fireIntensityClass === intensityClass
      ).length
    })),
    byDate,
    latestRun,
    latestDate,
    dod
  };
}

function filterVolcanoByProvince(items, province) {
  if (province === 'all') return items;
  const needle = province.toUpperCase();
  return items.filter((item) =>
    String(item.province || '')
      .toUpperCase()
      .includes(needle)
  );
}

function applyFilters(data, filters) {
  if (!data) return null;

  const { from, to, province } = filters;
  const effectiveFrom = from && to && from > to ? to : from;
  const effectiveTo = from && to && from > to ? from : to;
  const matchesProvince = (row) => province === 'all' || row.province === province;
  const selectedDate = effectiveTo || effectiveFrom || data.meta.latestDate || '';

  const nationalTrend = data.nationalTrend.filter((row) =>
    inRange(row.date, effectiveFrom, effectiveTo)
  );
  const provinceRiskAll = data.provinceRiskHeatmap.length
    ? data.provinceRiskHeatmap
    : data.provinceRiskLatest;
  const pollutantsDailyAll = data.pollutantsDaily.length
    ? data.pollutantsDaily
    : data.pollutants;
  const hasDailyRisk = data.provinceRiskHeatmap.length > 0;
  const hasDailyPollutants = data.pollutantsDaily.length > 0;

  const provinceRiskByProvince = provinceRiskAll.filter(matchesProvince);
  const pollutantsByProvince = pollutantsDailyAll.filter(matchesProvince);
  const provinceRiskPair = pickPair(provinceRiskByProvince, selectedDate);
  const provincePollutantPair = pickPair(pollutantsByProvince, selectedDate);

  const latestRiskDate =
    pickLatest(provinceRiskAll, selectedDate)?.date || selectedDate;
  const pointDate =
    province === 'all'
      ? latestRiskDate
      : provinceRiskPair.latest?.date || latestRiskDate;

  const provinceRiskLatest = hasDailyRisk
    ? provinceRiskAll.filter((row) => row.date === pointDate && matchesProvince(row))
    : data.provinceRiskLatest.filter(matchesProvince);

  const latestPollutantDate =
    pickLatest(pollutantsDailyAll, selectedDate)?.date || selectedDate;
  const pollutantDate =
    province === 'all'
      ? latestPollutantDate
      : provincePollutantPair.latest?.date || latestPollutantDate;

  const pollutants = hasDailyPollutants
    ? pollutantsDailyAll.filter(
        (row) => row.date === pollutantDate && matchesProvince(row)
      )
    : data.pollutants.filter(matchesProvince);
  const pollutantReference = hasDailyPollutants
    ? pollutantsDailyAll.filter((row) => row.date === pollutantDate)
    : data.pollutants;

  const provinceRiskHeatmap = provinceRiskAll.filter(
    (row) => inRange(row.date, effectiveFrom, effectiveTo) && matchesProvince(row)
  );
  const weatherScatter = data.weatherScatter.filter(
    (row) => inRange(row.date, effectiveFrom, effectiveTo) && matchesProvince(row)
  );
  const airDaily = pollutantsDailyAll.filter(
    (row) => inRange(row.date, effectiveFrom, effectiveTo) && matchesProvince(row)
  );
  const airDetail = airDaily.map((row) => {
    const weather =
      weatherScatter.find(
        (item) => item.province === row.province && item.date === row.date
      ) || {};
    return {
      ...row,
      temperature: weather.temperature ?? null,
      humidity: weather.humidity ?? null,
      windSpeed: weather.windSpeed ?? null,
      precipitation: weather.precipitation ?? null
    };
  });

  const riskDistribution = countByRisk(provinceRiskLatest);
  const aqiDistribution = pollutants.length
    ? countByAqi(pollutants)
    : data.aqiDistribution;

  const provinceSummary = provinceRiskLatest.map((risk) => {
    const air = pollutants.find((row) => row.province === risk.province) || {};
    return {
      ...risk,
      aqiCategory: air.aqiCategory || null,
      pm25Daily: air.pm25 ?? null,
      pm10Daily: air.pm10 ?? null
    };
  });

  const trend =
    province === 'all'
      ? nationalTrend
      : buildProvinceTrend(
          provinceRiskByProvince,
          pollutantsByProvince,
          effectiveFrom,
          effectiveTo
        );

  const nationalPair = pickPair(data.nationalTrend, selectedDate);
  let kpi;

  if (province === 'all') {
    const healthyCount = pollutants.filter(
      (row) => Number(row.usAqi) > 100
    ).length;
    kpi = {
      latest: nationalPair.latest
        ? {
            ...nationalPair.latest,
            citiesUnhealthyAqiCount: pollutants.length
              ? healthyCount
              : nationalPair.latest.citiesUnhealthyAqiCount
          }
        : null,
      previous: nationalPair.previous
    };
  } else {
    kpi = {
      latest: toProvinceKpi(
        provinceRiskPair.latest,
        provincePollutantPair.latest,
        provinceRiskPair.previous
      ),
      previous: toProvinceKpi(
        provinceRiskPair.previous,
        provincePollutantPair.previous,
        null
      )
    };
  }

  const volcanoItems = filterVolcanoByProvince(
    data.volcano?.items || [],
    province
  );
  const volcanoSummary = computeVolcanoSummary(volcanoItems);
  const volcanoLastUpdated = volcanoItems.reduce((latest, item) => {
    if (!item.scrapedAtUtc) return latest;
    if (!latest || item.scrapedAtUtc > latest) return item.scrapedAtUtc;
    return latest;
  }, null);

  const hotspotsAll = (data.hotspots || []).map((hotspot) => ({
    ...hotspot,
    provinceApprox:
      hotspot.provinceApprox ||
      nearestProvince(
        Number(hotspot.latitude),
        Number(hotspot.longitude),
        data.meta?.provinces || []
      )
  }));
  const hotspots = hotspotsAll.filter(
    (hotspot) =>
      inRange(hotspot.date || hotspot.runDate, effectiveFrom, effectiveTo) &&
      (province === 'all' || hotspot.provinceApprox === province)
  );
  const hotspotSummary = buildHotspotSummary(hotspots);

  return {
    ...data,
    nationalTrend,
    trend,
    provinceRiskLatest,
    provinceRiskHeatmap,
    pollutants,
    pollutantReference,
    pollutantsDaily: airDaily,
    airDetail,
    weatherScatter,
    riskDistribution,
    aqiDistribution,
    provinceSummary,
    kpi,
    volcanoItems,
    volcanoSummary,
    volcanoLastUpdated,
    hotspots,
    hotspotSummary,
    selectedDate: pointDate
  };
}

export function useGoldDashboard() {
  const [state, setState] = useState({
    data: null,
    source: null,
    loading: true,
    error: null
  });
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const retryingRef = useRef(false);

  const load = useCallback(async (options = {}) => {
    const silent = options.silent === true;
    if (!silent) {
      setState((previous) => ({ ...previous, loading: true, error: null }));
    }

    try {
      const result = await loadGoldDashboard({
        force: options.force,
        allowSnapshot: options.allowSnapshot !== false
      });
      setState({
        data: result.data,
        source: result.source,
        loading: false,
        error: null
      });

      setFilters((previous) => {
        if (previous.from || previous.to) return previous;
        return {
          ...previous,
          from: result.data.meta.dateRange.min || '',
          to: result.data.meta.dateRange.max || ''
        };
      });
    } catch (error) {
      if (silent) return;
      setState({ data: null, source: null, loading: false, error });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (state.source !== 'snapshot') return undefined;

    const timer = setInterval(() => {
      if (retryingRef.current) return;
      retryingRef.current = true;
      load({ force: true, allowSnapshot: false, silent: true }).finally(() => {
        retryingRef.current = false;
      });
    }, 15000);

    return () => clearInterval(timer);
  }, [state.source, load]);

  const reload = useCallback(() => load({ force: true }), [load]);
  const data = useMemo(() => applyFilters(state.data, filters), [state.data, filters]);

  return {
    ...state,
    data,
    filters,
    setFilters,
    reload
  };
}
