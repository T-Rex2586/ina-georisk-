import { fetchDataset } from './dataApi';

export async function fetchWindForDate(date) {
  const { data } = await fetchDataset(`/wind?date=${encodeURIComponent(date)}`);
  return Array.isArray(data) ? data : [];
}

export class WindService {
  constructor() {
    this.cacheKey = 'ina_wind_cache_v4';
    this.cacheExpiryMs = 10 * 60 * 1000;
    this.usedAzure = false;
    this.error = null;
    this.windData = [];
  }

  async fetchAllWindStations(forceRefresh = false) {
    if (!forceRefresh) {
      const cached = this.loadFromCache();
      if (cached && cached.length > 0) {
        this.usedAzure = true;
        this.windData = cached;
        return cached;
      }
    }

    try {
      const { data } = await fetchDataset('/wind');
      this.windData = data;
      this.usedAzure = data.length > 0;
      this.error = null;
      this.saveToCache(data);
      return data;
    } catch (err) {
      this.windData = [];
      this.usedAzure = false;
      this.error = err.message;
      console.warn('Gagal memuat angin dari Azure Gold:', err.message);
      return [];
    }
  }

  degreesToCardinal(degrees) {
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

  getWindAtLocation(lat, lon) {
    if (!this.windData || this.windData.length === 0) {
      return { speedKmH: 0, directionDeg: 0, cardinalDirection: '-' };
    }

    let nearest = this.windData[0];
    let minDistance = Infinity;

    for (const st of this.windData) {
      const d = Math.hypot(st.lat - lat, st.lon - lon);
      if (d < minDistance) {
        minDistance = d;
        nearest = st;
      }
    }

    return {
      speedKmH: nearest.speedKmH,
      directionDeg: nearest.directionDeg,
      cardinalDirection: nearest.cardinalDirection
    };
  }

  saveToCache(data) {
    try {
      localStorage.setItem(this.cacheKey, JSON.stringify({ timestamp: Date.now(), data }));
    } catch (e) {
      console.warn('Gagal simpan cache angin:', e);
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
