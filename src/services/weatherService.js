import { fetchDataset } from './dataApi';

export const WMO_WEATHER_CODES = {
  0: { label: 'Cerah', icon: 'Sun', color: '#facc15', desc: 'Langit cerah tanpa awan signifikan' },
  1: { label: 'Sebagian Cerah', icon: 'SunMedium', color: '#fde047', desc: 'Dominan cerah dengan awan tipis' },
  2: { label: 'Berawan Sebagian', icon: 'CloudSun', color: '#38bdf8', desc: 'Awan berselang-seling sinar matahari' },
  3: { label: 'Mendung', icon: 'Cloud', color: '#94a3b8', desc: 'Langit tertutup tutupan awan pekat' },
  45: { label: 'Kabut / Halimun', icon: 'CloudFog', color: '#cbd5e1', desc: 'Jarak pandang terbatas kabut atmosfer' },
  61: { label: 'Hujan Ringan', icon: 'CloudRain', color: '#38bdf8', desc: 'Hujan intensitas ringan 1 - 5 mm/jam' },
  63: { label: 'Hujan Sedang', icon: 'CloudRain', color: '#0ea5e9', desc: 'Hujan intensitas sedang 5 - 10 mm/jam' },
  65: { label: 'Hujan Lebat', icon: 'CloudLightning', color: '#ef4444', desc: 'Hujan deras lebat >10 mm/jam' },
  95: { label: 'Badai Petir', icon: 'Zap', color: '#f59e0b', desc: 'Hujan disertai petir dan konveksi kuat' }
};

export async function fetchWeatherForDate(date) {
  const { data } = await fetchDataset(`/weather?date=${encodeURIComponent(date)}`);
  return Array.isArray(data) ? data : [];
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = value => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export class WeatherService {
  constructor() {
    this.cachePrefix = 'ina_weather_gold_cache_v1_';
    this.cacheTtlMs = 10 * 60 * 1000;
    this.usedAzure = false;
    this.error = null;
    this.provinces = [];
  }

  async getAllWeather(forceRefresh = false) {
    const cacheKey = `${this.cachePrefix}all`;

    if (!forceRefresh) {
      const cached = this.loadCache(cacheKey);
      if (cached && cached.length > 0) {
        this.provinces = cached;
        this.usedAzure = true;
        return cached;
      }
    }

    try {
      const { data } = await fetchDataset('/weather');
      this.provinces = data;
      this.usedAzure = data.length > 0;
      this.error = null;
      this.saveCache(cacheKey, data);
      return data;
    } catch (err) {
      this.provinces = [];
      this.usedAzure = false;
      this.error = err.message;
      console.warn('Gagal memuat cuaca dari Azure Gold:', err.message);
      return [];
    }
  }

  async getForecast(lat, lon, locationName = '', forceRefresh = false) {
    const list = await this.getAllWeather(forceRefresh);
    if (!list.length) return null;

    const target = this.findProvince(list, lat, lon, locationName);
    if (!target) return null;

    return {
      ...target,
      location: { ...target.location, name: target.province },
      hazards: this.analyzeWeatherHazards(target.current, target.hourly, target.province)
    };
  }

  async getRegionalWeatherStations(forceRefresh = false) {
    const list = await this.getAllWeather(forceRefresh);
    return list.map(item => ({
      ...item,
      current: item.current,
      hazards: this.analyzeWeatherHazards(item.current, item.hourly, item.province),
      forecastSummary: item
    }));
  }

  findProvince(list, lat, lon, locationName) {
    if (locationName) {
      const query = locationName.toLowerCase();
      const exact = list.find(
        item => item.province.toLowerCase() === query || item.name.toLowerCase() === query
      );
      if (exact) return exact;

      const partial = list.find(
        item =>
          query.includes(item.province.toLowerCase()) ||
          item.province.toLowerCase().includes(query)
      );
      if (partial) return partial;
    }

    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      let nearest = null;
      let minDistance = Infinity;
      for (const item of list) {
        const distance = haversineKm(lat, lon, item.lat, item.lon);
        if (distance < minDistance) {
          minDistance = distance;
          nearest = item;
        }
      }
      return nearest;
    }

    return list[0] || null;
  }

  analyzeWeatherHazards(current = {}, hourly = [], locationName = '') {
    const hazards = [];
    const next24hRain = hourly.slice(0, 24).reduce((sum, item) => sum + (item.precipMm || 0), 0);
    const maxHourlyRain = Math.max(...hourly.slice(0, 24).map(item => item.precipMm || 0), 0);

    if (maxHourlyRain >= 15 || next24hRain >= 35) {
      hazards.push({
        id: 'urban_flood_warning',
        level: 'warning',
        title: 'Waspada Potensi Genangan Air & Cuaca Basah',
        badge: 'POTENSI GENANGAN',
        color: '#0284c7',
        icon: 'CloudRain',
        desc: `Curah hujan mencapai ${next24hRain.toFixed(1)} mm dalam 24 jam di ${locationName}. Waspadai genangan dan jarak pandang berkurang.`
      });
    }

    if (next24hRain >= 8) {
      hazards.push({
        id: 'washout_positive',
        level: 'info',
        title: 'Efek Pembersihan Polutan (Rain Wash-Out)',
        badge: 'PENURUNAN PM2.5',
        color: '#10b981',
        icon: 'Sparkles',
        desc: 'Hujan yang turun membantu mengendapkan partikulat PM2.5 sehingga kualitas udara membaik.'
      });
    } else if ((current.humidity || 0) > 85 && (current.windSpeed || 0) < 6) {
      hazards.push({
        id: 'smog_inversion',
        level: 'warning',
        title: 'Potensi Inversi Suhu & Penumpukan Asap/Kabut',
        badge: 'KABUT / SMOG',
        color: '#eab308',
        icon: 'CloudFog',
        desc: 'Kelembaban tinggi dan angin lemah berpotensi menahan partikulat polusi di lapisan bawah atmosfer.'
      });
    }

    if ((current.temp || 0) >= 33 && (current.humidity || 0) <= 50 && (current.windSpeed || 0) >= 16) {
      hazards.push({
        id: 'fire_weather_high',
        level: 'critical',
        title: 'Indeks Cuaca Karhutla Kritis (Fire Weather Index Tinggi)',
        badge: 'ESKALASI HOTSPOT',
        color: '#f97316',
        icon: 'Flame',
        desc: `Kombinasi suhu ${current.temp}°C, kelembaban ${current.humidity}%, dan angin ${current.windSpeed} km/j mempercepat pengeringan bahan bakar.`
      });
    }

    if (hazards.length === 0) {
      hazards.push({
        id: 'safe_weather',
        level: 'info',
        title: 'Status Hidrometeorologi Aman & Terkendali',
        badge: 'STATUS KONDUSIF',
        color: '#10b981',
        icon: 'ShieldCheck',
        desc: `Tidak terdeteksi ancaman cuaca ekstrem di ${locationName || 'wilayah ini'} berdasarkan data Azure Gold.`
      });
    }

    return hazards;
  }

  loadCache(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.timestamp < this.cacheTtlMs) return parsed.data;
    } catch (e) {
      return null;
    }
    return null;
  }

  saveCache(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify({ timestamp: Date.now(), data }));
    } catch (e) {
      // quota exceeded / private mode
    }
  }
}
