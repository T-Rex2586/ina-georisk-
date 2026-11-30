import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { VOLCANO_DATABASE } from '../data/volcanoes';
import { AirQualityService } from '../services/airQualityService';
import { HotspotService } from '../services/hotspotService';
import { WindService } from '../services/windService';
import { WeatherService } from '../services/weatherService';
import { AlertService } from '../services/alertService';

const airQualityService = new AirQualityService();
const hotspotService = new HotspotService();
const windService = new WindService();
const weatherService = new WeatherService();

const EnvironmentContext = createContext(null);

export function EnvironmentProvider({ children }) {
  const started = useRef(false);
  const [state, setState] = useState({
    airQuality: [],
    hotspots: [],
    windStations: [],
    weatherStations: [],
    alerts: [],
    loading: true,
    error: null,
    lastUpdated: null,
    isDemo: true
  });

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const load = async () => {
      const results = await Promise.allSettled([
        airQualityService.fetchAllStations(),
        hotspotService.loadHotspots(),
        windService.fetchAllWindStations(),
        weatherService.getRegionalWeatherStations()
      ]);

      const airQuality = results[0].status === 'fulfilled' ? results[0].value : [];
      const hotspots = results[1].status === 'fulfilled' ? results[1].value : [];
      const windStations = results[2].status === 'fulfilled' ? results[2].value : [];
      const weatherStations = results[3].status === 'fulfilled' ? results[3].value : [];

      const alerts = AlertService.evaluateAlerts({
        volcanoes: VOLCANO_DATABASE,
        airQualityStations: airQuality,
        hotspots
      });

      const isDemo = hotspotService.isDemo || airQualityService.isDemo;
      const hasAnyData = airQuality.length > 0 || hotspots.length > 0;

      setState({
        airQuality,
        hotspots,
        windStations,
        weatherStations,
        alerts,
        loading: false,
        error: hasAnyData ? null : 'Data lingkungan belum dapat dimuat.',
        lastUpdated: new Date(),
        isDemo
      });
    };

    load();
  }, []);

  const value = useMemo(() => {
    const { hotspots, airQuality, isDemo, lastUpdated } = state;
    const hotspots24h = hotspots.filter(h => (h.daysAgo ?? 0) <= 1).length;
    const worstAqiStation = airQuality.reduce(
      (worst, station) => (!worst || station.aqi > worst.aqi ? station : worst),
      null
    );
    const volcanoesWatched = VOLCANO_DATABASE.filter(v => v.level >= 2).length;
    const volcanoesSiaga = VOLCANO_DATABASE.filter(v => v.level >= 3).length;

    return {
      ...state,
      volcanoes: VOLCANO_DATABASE,
      windService,
      dataMode: isDemo ? 'demo' : 'live',
      dataModeLabel: isDemo ? 'Sebagian cadangan' : 'Data live',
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
