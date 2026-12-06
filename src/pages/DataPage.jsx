import React, { useMemo, useState } from 'react';
import { Download, Search, Table2, Wind, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';

const PAGE_SIZE = 10;

function formatNumber(value) {
  return new Intl.NumberFormat('id-ID').format(value);
}

function formatTimestamp(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

function downloadCsv(filename, rows) {
  const csv = rows
    .map(row => row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function DataPage({ embedded = false }) {
  const { hotspots, airQuality, loading, isDemo, isAzure, lastUpdated } = useEnvironment();
  const [tab, setTab] = useState('hotspots');
  const [query, setQuery] = useState('');
  const [island, setIsland] = useState('all');
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState('time');
  const [sortDir, setSortDir] = useState('desc');

  const islands = useMemo(() => {
    const values = new Set(hotspots.map(hotspot => hotspot.island).filter(Boolean));
    return ['all', ...Array.from(values).sort()];
  }, [hotspots]);

  const filteredHotspots = useMemo(() => {
    const q = query.trim().toLowerCase();
    return hotspots.filter(hotspot => {
      if (island !== 'all' && hotspot.island !== island) return false;
      if (!q) return true;
      return [hotspot.province, hotspot.island, hotspot.sensor, hotspot.satellite]
        .filter(Boolean)
        .some(value => String(value).toLowerCase().includes(q));
    });
  }, [hotspots, island, query]);

  const filteredAirQuality = useMemo(() => {
    const q = query.trim().toLowerCase();
    return airQuality.filter(station => {
      if (!q) return true;
      return [station.name, station.province, station.category]
        .filter(Boolean)
        .some(value => String(value).toLowerCase().includes(q));
    });
  }, [airQuality, query]);

  const sortedHotspots = useMemo(() => {
    const copy = [...filteredHotspots];
    copy.sort((a, b) => {
      if (sortKey === 'frp') return a.frp - b.frp;
      return `${a.acqDate} ${a.acqTime}`.localeCompare(`${b.acqDate} ${b.acqTime}`);
    });
    return sortDir === 'desc' ? copy.reverse() : copy;
  }, [filteredHotspots, sortKey, sortDir]);

  const sortedAirQuality = useMemo(() => {
    const copy = [...filteredAirQuality];
    copy.sort((a, b) => a.aqi - b.aqi);
    return sortDir === 'desc' ? copy.reverse() : copy;
  }, [filteredAirQuality, sortDir]);

  const islandSummary = useMemo(() => {
    const counts = {};
    hotspots.forEach(hotspot => {
      const key = hotspot.island || 'Lainnya';
      counts[key] = (counts[key] || 0) + 1;
    });
    const max = Math.max(1, ...Object.values(counts));
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, value]) => ({ name, value, percent: Math.round((value / max) * 100) }));
  }, [hotspots]);

  const rows = tab === 'hotspots' ? sortedHotspots : sortedAirQuality;
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = rows.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE);

  const changeTab = nextTab => {
    setTab(nextTab);
    setSortKey(nextTab === 'airQuality' ? 'aqi' : 'time');
    setSortDir('desc');
    setPage(0);
  };

  const changeQuery = value => {
    setQuery(value);
    setPage(0);
  };

  const toggleSort = key => {
    if (sortKey === key) {
      setSortDir(value => (value === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
    setPage(0);
  };

  const sortMark = key => (sortKey === key ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '');

  const handleExport = () => {
    if (tab === 'hotspots') {
      downloadCsv('georisk-hotspot.csv', [
        ['tanggal', 'waktu', 'lintang', 'bujur', 'frp_mw', 'sensor', 'keyakinan', 'pulau', 'provinsi'],
        ...filteredHotspots.map(hotspot => [
          hotspot.acqDate,
          hotspot.acqTime,
          hotspot.lat,
          hotspot.lon,
          hotspot.frp,
          hotspot.sensor,
          hotspot.confidence,
          hotspot.island,
          hotspot.province
        ])
      ]);
      return;
    }
    downloadCsv('georisk-kualitas-udara.csv', [
      ['kota', 'provinsi', 'aqi_us', 'kategori_aqi', 'ispu', 'kategori_ispu', 'polutan_dominan', 'pm25', 'pm10', 'sumber', 'waktu'],
      ...filteredAirQuality.map(station => [
        station.name,
        station.province,
        station.aqi,
        station.category,
        station.ispu,
        station.ispuCategory,
        station.dominantPollutant,
        station.pollutants.pm2_5.value,
        station.pollutants.pm10.value,
        station.source,
        station.timestamp
      ])
    ]);
  };

  return (
    <div className={`fs-page fs-data-page ${embedded ? 'fs-page--embedded' : ''}`}>
      <div className="fs-container">
        <header className="fs-page-head">
          <div>
            <span className="fs-eyebrow">DATA LINGKUNGAN</span>
            <h1>Data yang bisa diperiksa.</h1>
            <p>
              Tabel titik panas dan kualitas udara dari sumber yang terhubung.
              Data dibaca langsung dari Azure Gold; tidak ada data cadangan.
            </p>
          </div>
          <div className="fs-page-head__meta">
            <span className={`fs-data-tag ${isAzure ? 'is-live' : 'is-demo'}`}>
              {isAzure ? 'Azure Gold' : 'Azure belum tersedia'}
            </span>
            <span>Dimuat {formatTimestamp(lastUpdated)}</span>
          </div>
        </header>

        <div className="fs-data-summary">
          <div className="fs-data-summary__stats">
            <div><span>Total hotspot</span><strong>{formatNumber(hotspots.length)}</strong><small>{isAzure ? 'azure' : 'tidak tersedia'}</small></div>
            <div><span>FRP ≥ 50 MW</span><strong>{formatNumber(hotspots.filter(h => h.frp >= 50).length)}</strong><small>titik panas tinggi</small></div>
            <div><span>Provinsi AQI</span><strong>{formatNumber(airQuality.length)}</strong><small>Azure Gold</small></div>
          </div>
          <div className="fs-data-summary__chart">
            <div className="fs-data-summary__chart-head">
              <span>Titik panas per pulau</span>
              <small>{isAzure ? 'azure gold' : 'tidak tersedia'}</small>
            </div>
            {islandSummary.length === 0 ? (
              <p className="fs-data-bars-empty">Belum ada data pulau.</p>
            ) : islandSummary.map(item => (
              <div className="fs-data-bar" key={item.name}>
                <span>{item.name}</span>
                <div><i style={{ width: `${item.percent}%` }} /></div>
                <b>{formatNumber(item.value)}</b>
              </div>
            ))}
          </div>
        </div>

        <div className="fs-data-tabs">
          <button
            type="button"
            className={tab === 'hotspots' ? 'is-active' : ''}
            onClick={() => changeTab('hotspots')}
          >
            <Table2 size={15} /> Titik panas
            <span>{formatNumber(filteredHotspots.length)}</span>
          </button>
          <button
            type="button"
            className={tab === 'airQuality' ? 'is-active' : ''}
            onClick={() => changeTab('airQuality')}
          >
            <Wind size={15} /> Kualitas udara
            <span>{formatNumber(filteredAirQuality.length)}</span>
          </button>
        </div>

        <div className="fs-data-toolbar">
          <label className="fs-search">
            <Search size={15} />
            <input
              value={query}
              onChange={event => changeQuery(event.target.value)}
              placeholder={tab === 'hotspots' ? 'Cari pulau, provinsi, atau sensor…' : 'Cari kota atau provinsi…'}
            />
          </label>

          {tab === 'hotspots' && (
            <select
              className="fs-select"
              value={island}
              onChange={event => { setIsland(event.target.value); setPage(0); }}
            >
              {islands.map(item => (
                <option key={item} value={item}>{item === 'all' ? 'Semua pulau' : item}</option>
              ))}
            </select>
          )}

          <button type="button" className="fs-btn fs-btn--ghost fs-btn--table" onClick={handleExport}>
            <Download size={14} /> CSV
          </button>
        </div>

        <div className="fs-table-wrap">
          {loading ? (
            <div className="fs-table-loading">Memuat data…</div>
          ) : pageRows.length === 0 ? (
            <div className="fs-table-empty">
              <strong>Data belum tersedia</strong>
              <span>Coba ubah filter atau muat ulang halaman.</span>
            </div>
          ) : tab === 'hotspots' ? (
            <table className="fs-table">
              <thead>
                <tr>
                  <th><button type="button" className="fs-th-sort" onClick={() => toggleSort('time')}>Waktu{sortMark('time')}</button></th>
                  <th>Posisi</th>
                  <th><button type="button" className="fs-th-sort" onClick={() => toggleSort('frp')}>FRP{sortMark('frp')}</button></th>
                  <th>Sensor</th>
                  <th>Keyakinan</th>
                  <th>Wilayah</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map(hotspot => (
                  <tr key={hotspot.id}>
                    <td>{hotspot.acqDate}<small>{hotspot.acqTime}</small></td>
                    <td>{Number(hotspot.lat).toFixed(3)}, {Number(hotspot.lon).toFixed(3)}</td>
                    <td><b>{hotspot.frp} MW</b></td>
                    <td>{hotspot.sensor}</td>
                    <td>{hotspot.confidence}</td>
                    <td>{hotspot.province || hotspot.island || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="fs-table">
              <thead>
                <tr>
                  <th>Kota</th>
                  <th><button type="button" className="fs-th-sort" onClick={() => toggleSort('aqi')}>AQI (US){sortMark('aqi')}</button></th>
                  <th>Kategori AQI</th>
                  <th>ISPU</th>
                  <th>PM2.5</th>
                  <th>PM10</th>
                  <th>Sumber</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map(station => (
                  <tr key={station.id}>
                    <td>{station.name}<small>{station.province}</small></td>
                    <td><b>{station.aqi}</b></td>
                    <td>{station.category}</td>
                    <td><b>{station.ispu ?? '—'}</b><small>{station.ispuCategory || '—'}</small></td>
                    <td>{station.pollutants.pm2_5.value} µg/m³</td>
                    <td>{station.pollutants.pm10.value} µg/m³</td>
                    <td>{station.source || 'Azure Gold'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="fs-pagination">
          <span>
            {rows.length === 0 ? '0 data' : `${currentPage * PAGE_SIZE + 1}–${Math.min((currentPage + 1) * PAGE_SIZE, rows.length)} dari ${formatNumber(rows.length)}`}
          </span>
          <div>
            <button
              type="button"
              className="fs-icon-btn"
              disabled={currentPage === 0}
              onClick={() => setPage(value => Math.max(0, value - 1))}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="fs-icon-btn"
              disabled={currentPage >= pageCount - 1}
              onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        <p className="fs-data-note">
              Catatan: data hotspot dibaca dari Azure Gold (dashboard_fire_hotspots).
          Data wilayah administratif memakai dataset 2012.
        </p>
      </div>
    </div>
  );
}
