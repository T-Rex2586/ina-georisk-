import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AirQualityService } from '../services/airQualityService';
import { HotspotService } from '../services/hotspotService';
import { WindService } from '../services/windService';
import { WeatherService } from '../services/weatherService';
import { AlertService } from '../services/alertService';
import { fetchDataset } from '../services/dataApi';

const airQualityService = new AirQualityService();
const hotspotService = new HotspotService();
const windService = new WindService();
const weatherService = new WeatherService();

const EnvironmentContext = createContext(null);

function settled(result, fallback) {
  return result && result.status === 'fulfilled' ? result.value : fallback;
}

function dataset(result) {
  const value = settled(result, null);
  return value && Array.isArray(value.data) ? value.data : [];
}

export function EnvironmentProvider({ children }) {
  const started = useRef(false);
  const [state, setState] = useState({
    airQuality: [],
    hotspots: [],
    windStations: [],
    weatherStations: [],
    volcanoes: [],
    provinceRisk: [],
    nationalKpi: [],
    volcanoSummary: [],
    hotspotGrid: [],
    mlFeatures: [],
    alerts: [],
    loading: true,
    error: null,
    lastUpdated: null,
    isAzure: false,
    isDemo: false
  });

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const load = async () => {
      const results = await Promise.allSettled([
        airQualityService.fetchAllStations(),
        hotspotService.loadHotspots(),
        windService.fetchAllWindStations(),
        weatherService.getRegionalWeatherStations(),
        fetchDataset('/volcanoes'),
        fetchDataset('/province-risk'),
        fetchDataset('/national-kpi'),
        fetchDataset('/volcano-summary'),
        fetchDataset('/hotspot-grid'),
        fetchDataset('/ml-features')
      ]);

      const airQuality = settled(results[0], []);
      const hotspots = settled(results[1], []);
      const windStations = settled(results[2], []);
      const weatherStations = settled(results[3], []);
      const volcanoes = dataset(results[4]);
      const provinceRisk = dataset(results[5]);
      const nationalKpi = dataset(results[6]);
      const volcanoSummary = dataset(results[7]);
      const hotspotGrid = dataset(results[8]);
      const mlFeatures = dataset(results[9]);

      const alerts = AlertService.evaluateAlerts({
        volcanoes,
        airQualityStations: airQuality,
        hotspots
      });

      const hasAnyData =
        airQuality.length > 0 ||
        hotspots.length > 0 ||
        volcanoes.length > 0 ||
        weatherStations.length > 0 ||
        provinceRisk.length > 0;

      const isAzure = Boolean(
        airQualityService.usedAzure ||
        hotspotService.usedAzure ||
        windService.usedAzure ||
        weatherService.usedAzure ||
        volcanoes.length > 0 ||
        provinceRisk.length > 0 ||
        nationalKpi.length > 0 ||
        volcanoSummary.length > 0 ||
        hotspotGrid.length > 0 ||
        mlFeatures.length > 0
      );

      setState({
        airQuality,
        hotspots,
        windStations,
        weatherStations,
        volcanoes,
        provinceRisk,
        nationalKpi,
        volcanoSummary,
        hotspotGrid,
        mlFeatures,
        alerts,
        loading: false,
        error: hasAnyData ? null : 'Data Azure Gold belum dapat dimuat.',
        lastUpdated: new Date(),
        isAzure,
        isDemo: !isAzure
      });
    };

    load();
  }, []);

  const value = useMemo(() => {
    const {
      hotspots,
      airQuality,
      volcanoes,
      isAzure,
      isDemo,
      lastUpdated
    } = state;

    const hotspots24h = hotspots.filter(h => (h.daysAgo ?? 0) <= 1).length;
    const worstAqiStation = airQuality.reduce(
      (worst, station) => (!worst || station.aqi > worst.aqi ? station : worst),
      null
    );
    const volcanoesWatched = volcanoes.filter(v => v.level >= 2).length;
    const volcanoesSiaga = volcanoes.filter(v => v.level >= 3).length;

    return {
      ...state,
      windService,
      dataMode: isAzure ? 'azure' : 'unavailable',
      dataModeLabel: isAzure ? 'Azure Gold' : 'Data Azure belum tersedia',
      stats: {
        hotspots24h,
        hotspotsTotal: hotspots.length,
        highFrp: hotspots.filter(h => h.frp >= 50).length,
        worstAqi: worstAqiStation ? worstAqiStation.aqi : null,
        worstAqiStation,
        volcanoesWatched,
        volcanoesSiaga,
        stations: airQuality.length,
        lastUpdated
      }
    };
  }, [state]);

  return <EnvironmentContext.Provider value={value}>{children}</EnvironmentContext.Provider>;
}

export function useEnvironment() {
  const context = useContext(EnvironmentContext);
  if (!context) throw new Error('useEnvironment harus dipakai di dalam EnvironmentProvider');
  return context;
}
