import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Flame,
  Mountain,
  Wind,
  Layers,
  X,
  SlidersHorizontal,
  ArrowRight
} from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';
import MapContainer from '../components/MapContainer';
import { CONFIG } from '../config/constants';

const layerLabels = [
  { key: 'hotspots', label: 'Titik panas', icon: Flame },
  { key: 'volcanoes', label: 'Gunung api', icon: Mountain },
  { key: 'airQuality', label: 'Kualitas udara', icon: Wind },
  { key: 'windVectors', label: 'Aliran angin', icon: Wind },
  { key: 'ashPlumes', label: 'Sebaran abu', icon: Mountain },
  { key: 'weather', label: 'Cuaca', icon: Wind }
];

function formatNumber(value) {
  return new Intl.NumberFormat('id-ID').format(value);
}

export default function MapPage({ embedded = false }) {
  const {
    airQuality,
    hotspots,
    windStations,
    weatherStations,
    volcanoes,
    windService,
    stats,
    loading,
    isDemo
  } = useEnvironment();

  const [layers, setLayers] = useState({
    hotspots: true,
    volcanoes: true,
    ashPlumes: true,
    windVectors: true,
    airQuality: true,
    weather: false,
    so2: false,
    clouds: false
  });
  const [baseMap, setBaseMap] = useState('dark');
  const [selected, setSelected] = useState(null);
  const [timeRange, setTimeRange] = useState('48h');
  const [island, setIsland] = useState('all');
  const [coords, setCoords] = useState({ lat: -2.5489, lon: 118.0149 });
  const [panelOpen, setPanelOpen] = useState(false);

  const islands = useMemo(() => {
    const set = new Set(hotspots.map(h => h.island).filter(Boolean));
    return ['all', ...Array.from(set).sort()];
  }, [hotspots]);

  const visibleHotspots = useMemo(() => {
    return hotspots.filter(hotspot => {
      const daysAgo = hotspot.daysAgo ?? 0;
      if (timeRange === '24h' && daysAgo > 1) return false;
      if (timeRange === '48h' && daysAgo > 2) return false;
      if (island !== 'all' && hotspot.island !== island) return false;
      return true;
    });
  }, [hotspots, timeRange, island]);

  const toggleLayer = key => {
    setLayers(previous => ({ ...previous, [key]: !previous[key] }));
  };

  return (
    <div className={`fs-map-page ${embedded ? 'fs-map-page--embedded' : ''}`}>
      <div className="fs-map-page__canvas">
        {loading ? (
          <div className="fs-map-loading fs-map-loading--full">
            <span>Memuat peta dan data lingkungan…</span>
          </div>
        ) : (
          <MapContainer
            volcanoes={volcanoes}
            airQuality={airQuality}
            hotspots={visibleHotspots}
            windStations={windStations}
            weatherStations={weatherStations}
            layers={layers}
            baseMap={baseMap}
            flyToCoord={null}
            onSelectItem={(type, data) => setSelected({ type, data })}
            onCursorMove={setCoords}
            windService={windService}
            fitIndonesia
            mapPaddingLeft={320}
            externalDetail
          />
        )}
      </div>

      <aside className={`fs-map-panel ${panelOpen ? 'is-open' : ''}`}>
        <div className="fs-map-panel__head">
          <div>
            <span className="fs-eyebrow">PETA RISIKO</span>
            <h1>Peta pemantauan</h1>
          </div>
          <span className={`fs-data-tag ${isDemo ? 'is-demo' : 'is-live'}`}>
            {isDemo ? 'Cadangan' : 'Live'}
          </span>
        </div>

        <div className="fs-map-stats">
          <div><strong>{formatNumber(visibleHotspots.length)}</strong><span>titik panas</span></div>
          <div><strong>{stats.worstAqi ?? '—'}</strong><span>AQI terburuk</span></div>
          <div><strong>{stats.volcanoesSiaga}</strong><span>gunung siaga</span></div>
        </div>

        <div className="fs-panel-section">
          <div className="fs-panel-title"><Layers size={13} /> Layer</div>
          <div className="fs-layer-list">
            {layerLabels.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                className={`fs-layer-toggle ${layers[key] ? 'is-on' : ''}`}
                onClick={() => toggleLayer(key)}
              >
                <span className="fs-layer-toggle__icon"><Icon size={13} /></span>
                <span>{label}</span>
                <i />
              </button>
            ))}
          </div>
        </div>

        <div className="fs-panel-section">
          <div className="fs-panel-title"><SlidersHorizontal size={13} /> Filter</div>
          <div className="fs-segmented">
            {['24h', '48h', '7d'].map(range => (
              <button
                key={range}
                type="button"
                className={timeRange === range ? 'is-active' : ''}
                onClick={() => setTimeRange(range)}
              >
                {range.replace('h', ' jam').replace('7d', '7 hari')}
              </button>
            ))}
          </div>
          <label className="fs-select-label" htmlFor="island-filter">Pulau</label>
          <select
            id="island-filter"
            className="fs-select"
            value={island}
            onChange={event => setIsland(event.target.value)}
          >
            {islands.map(item => (
              <option key={item} value={item}>{item === 'all' ? 'Semua pulau' : item}</option>
            ))}
          </select>
        </div>

        <div className="fs-panel-section">
          <div className="fs-panel-title">Basemap</div>
          <div className="fs-basemap-list">
            {[
              { key: 'dark', label: 'Gelap' },
              { key: 'satellite', label: 'Satelit' },
              { key: 'topo', label: 'Topografi' }
            ].map(item => (
              <button
                key={item.key}
                type="button"
                className={baseMap === item.key ? 'is-active' : ''}
                onClick={() => setBaseMap(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="fs-map-legend">
          {CONFIG.AQI_CATEGORIES.slice(0, 4).map(category => (
            <span key={category.label}>
              <i style={{ background: category.color }} />
              {category.label}
            </span>
          ))}
        </div>
      </aside>

      {selected && (
        <aside className="fs-detail-panel">
          <button className="fs-detail-panel__close" onClick={() => setSelected(null)} aria-label="Tutup detail">
            <X size={18} />
          </button>
          {selected.type === 'volcano' && (
            <>
              <span className={`fs-status-badge level-${selected.data.level}`}>{selected.data.statusText}</span>
              <h2>{selected.data.name}</h2>
              <p className="fs-detail-panel__sub">{selected.data.province}</p>
              <div className="fs-detail-grid">
                <div><span>Elevasi</span><b>{formatNumber(selected.data.elevation)} m</b></div>
                <div><span>Kolom abu</span><b>{formatNumber(selected.data.ashColumnMeters)} m</b></div>
                <div><span>Radius bahaya</span><b>{selected.data.dangerRadiusKm} km</b></div>
                <div><span>Arah abu</span><b>{selected.data.currentAshDirection || '—'}</b></div>
              </div>
              <p className="fs-detail-panel__text">{selected.data.activitySummary}</p>
              <div className="fs-recommendation">
                <strong>Rekomendasi</strong>
                <p>{selected.data.recommendation}</p>
              </div>
            </>
          )}
          {selected.type === 'airQuality' && (
            <>
              <span className="fs-status-badge" style={{ color: selected.data.color, borderColor: selected.data.color }}>
                AQI {selected.data.aqi} · {selected.data.category}
              </span>
              <h2>{selected.data.name}</h2>
              <p className="fs-detail-panel__sub">{selected.data.province}</p>
              <div className="fs-detail-grid">
                <div><span>ISPU</span><b>{selected.data.ispu}</b></div>
                <div><span>PM2.5</span><b>{selected.data.pollutants.pm2_5.value} µg/m³</b></div>
                <div><span>PM10</span><b>{selected.data.pollutants.pm10.value} µg/m³</b></div>
                <div><span>Sumber</span><b>{String(selected.data.source).includes('Fallback') ? 'Cadangan' : 'Live'}</b></div>
              </div>
              <p className="fs-detail-panel__text">{selected.data.categoryDesc}</p>
            </>
          )}
          {selected.type === 'weather' && (
            <>
              <span className="fs-status-badge">{selected.data.current?.weatherLabel || 'Cuaca'}</span>
              <h2>{selected.data.name}</h2>
              <p className="fs-detail-panel__sub">Stasiun cuaca regional</p>
              <div className="fs-detail-grid">
                <div><span>Suhu</span><b>{selected.data.current?.temp ?? '—'}°C</b></div>
                <div><span>Kelembapan</span><b>{selected.data.current?.humidity ?? '—'}%</b></div>
                <div><span>Angin</span><b>{selected.data.current?.windSpeed ?? '—'} km/j</b></div>
                <div><span>Hujan</span><b>{selected.data.current?.precipitation ?? '—'} mm</b></div>
              </div>
            </>
          )}
        </aside>
      )}

      <button
        type="button"
        className="fs-map-panel-toggle"
        onClick={() => setPanelOpen(value => !value)}
      >
        <SlidersHorizontal size={15} />
        {panelOpen ? 'Tutup filter' : 'Filter & layer'}
      </button>

      <div className="fs-map-coords">
        {coords.lat.toFixed(4)}°, {coords.lon.toFixed(4)}°
      </div>

      <div className="fs-map-hint">
        <span>Klik marker untuk detail</span>
        <Link to={embedded ? '/dashboard/data' : '/data'}>Lihat tabel data <ArrowRight size={13} /></Link>
      </div>
    </div>
  );
}
