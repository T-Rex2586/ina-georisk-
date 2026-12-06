import { fetchDataset } from './dataApi';

export async function fetchAirQualityForDate(date) {
  const { data } = await fetchDataset(`/air-quality?date=${encodeURIComponent(date)}`);
  return Array.isArray(data) ? data : [];
}

export class AirQualityService {
  constructor() {
    this.cacheKey = 'ina_air_quality_cache_v4';
    this.cacheExpiryMs = 5 * 60 * 1000;
    this.isDemo = false;
    this.usedAzure = false;
    this.error = null;
  }

  async fetchAllStations(forceRefresh = false) {
    if (!forceRefresh) {
      const cached = this.loadFromCache();
      if (cached && cached.length > 0) {
        this.usedAzure = true;
        return cached;
      }
    }

    try {
      const { data } = await fetchDataset('/air-quality');
      this.usedAzure = data.length > 0;
      this.isDemo = false;
      this.error = null;
      this.saveToCache(data);
      return data;
    } catch (err) {
      this.usedAzure = false;
      this.isDemo = false;
      this.error = err.message;
      console.warn('Gagal memuat kualitas udara dari Azure Gold:', err.message);
      return [];
    }
  }

  saveToCache(data) {
    try {
      localStorage.setItem(this.cacheKey, JSON.stringify({ timestamp: Date.now(), data }));
    } catch (e) {
      console.warn('Gagal simpan cache AQI:', e);
    }
  }

  loadFromCache() {
    try {
      const raw = localStorage.getItem(this.cacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.timestamp < this.cacheExpiryMs) return parsed.data;
    } catch (e) {
      return null;
    }
    return null;
  }
}
