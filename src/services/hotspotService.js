import { fetchDataset } from './dataApi';

export class HotspotService {
  constructor() {
    this.isDemo = false;
    this.usedAzure = false;
    this.error = null;
    this.hotspots = [];
    this.filteredHotspots = [];
    this.activeFilters = {
      timeRange: '7d',
      sensor: 'all',
      minFrp: 0,
      confidence: 'all'
    };
  }

  async loadHotspots() {
    try {
      // 30 hari cukup untuk seluruh data yang ada di Gold saat ini, dan
      // batas 7 hari di API sudah dihapus. Filter tanggal di peta bebas
      // memilih rentang di dalam jendela ini.
      const { data } = await fetchDataset('/hotspots?days=30');
      this.hotspots = data;
      this.usedAzure = data.length > 0;
      this.error = null;
      this.applyFilters();
      return this.filteredHotspots;
    } catch (err) {
      this.hotspots = [];
      this.filteredHotspots = [];
      this.usedAzure = false;
      this.error = err.message;
      console.warn('Gagal memuat titik panas dari Azure Gold:', err.message);
      return [];
    }
  }

  applyFilters(newFilters = {}) {
    this.activeFilters = { ...this.activeFilters, ...newFilters };

    // Rentang tanggal diurus oleh filter peta (Mulai–Selesai). Service tidak
    // lagi membuang baris berdasarkan umur, supaya data lama ikut terbawa.
    this.filteredHotspots = this.hotspots.filter(h => {
      if (this.activeFilters.sensor !== 'all' && h.sensor !== this.activeFilters.sensor) return false;
      if (h.frp < this.activeFilters.minFrp) return false;
      if (this.activeFilters.confidence === 'high' && h.confidence !== 'high' && h.confidence !== 'h') return false;
      return true;
    });

    return this.filteredHotspots;
  }
}
