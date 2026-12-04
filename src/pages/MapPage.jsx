import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Flame,
  Mountain,
  Wind,
  Layers,
  X,
  SlidersHorizontal,
  CalendarDays,
  ArrowRight,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';
import MapContainer from '../components/MapContainer';
import DateRangePicker from '../components/DateFilterPicker';
import RiskScoreCard from '../components/RiskScoreCard';
import { CONFIG } from '../config/constants';
import regionService from '../services/regionService';

const layerLabels = [
  { key: 'hotspots', label: 'Titik panas', icon: Flame },
  { key: 'volcanoes', label: 'Gunung api', icon: Mountain },
  { key: 'airQuality', label: 'Kualitas udara', icon: Wind },
  { key: 'windVectors', label: 'Aliran angin', icon: Wind },
  { key: 'weather', label: 'Cuaca', icon: Wind }
];

function formatNumber(value) {
  return new Intl.NumberFormat('id-ID').format(value);
}

function formatDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

/** Hanya field gunung api yang benar-benar ada isinya. */
function volcanoFields(volcano) {
  if (!volcano) return [];
  return [
    volcano.elevation ? { label: 'Elevasi', value: `${formatNumber(volcano.elevation)} m` } : null,
    volcano.ashColumnMeters ? { label: 'Kolom abu', value: `${formatNumber(volcano.ashColumnMeters)} m` } : null,
    volcano.dangerRadiusKm ? { label: 'Radius bahaya', value: `${volcano.dangerRadiusKm} km` } : null,
    volcano.currentAshDirection ? { label: 'Arah abu', value: volcano.currentAshDirection } : null
  ].filter(Boolean);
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
    loading
  } = useEnvironment();

  const [layers, setLayers] = useState({
    hotspots: true,
    volcanoes: true,
    windVectors: true,
    airQuality: true,
    weather: false,
    so2: false,
    clouds: false
  });
  const [baseMap, setBaseMap] = useState('satellite');
  const [selected, setSelected] = useState(null);
  const [range, setRange] = useState({ start: null, end: null });
  const [coords, setCoords] = useState({ lat: -2.5489, lon: 118.0149 });
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelHidden, setPanelHidden] = useState(false);
  const [provinceCode, setProvinceCode] = useState('all');
  const [flyTo, setFlyTo] = useState(null);
  const [provinceGeo, setProvinceGeo] = useState(null);
  const [showProvinceBorders, setShowProvinceBorders] = useState(true);

  const provinces = useMemo(() => regionService.getAllProvinces(), []);
  const selectedProvince = provinces.find(
    province => String(province.code) === String(provinceCode)
  ) || null;

  useEffect(() => {
    let active = true;
    fetch('/data/indonesia-provinces.geojson')
      .then(response => (response.ok ? response.json() : null))
      .then(data => {
        if (active && data) setProvinceGeo(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const selectProvinceByName = rawName => {
    const normalized = String(rawName || '').toLowerCase();
    const alias = {
      'di. aceh': 'Aceh',
      probanten: 'Banten',
      'daerah istimewa yogyakarta': 'Di Yogyakarta',
      'bangka belitung': 'Kepulauan Bangka Belitung',
      'nusatenggara barat': 'Nusa Tenggara Barat',
      'irian jaya barat': 'Papua Barat',
      'irian jaya tengah': 'Papua',
      'irian jaya timur': 'Papua'
    }[normalized] || rawName;
    const clean = value => String(value || '').toLowerCase().replace(/[^a-z]/g, '');
    const match = provinces.find(province => clean(province.name) === clean(alias));
    if (match) setProvinceCode(match.code);
  };

  const provinceInfo = useMemo(() => {
    if (!selectedProvince) return null;
    const name = selectedProvince.name.toLowerCase();
    const regencies = regionService.getRegenciesByProvinceCode(selectedProvince.code);
    const withCoords = regencies.filter(
      regency => Number.isFinite(Number(regency.lat)) && Number.isFinite(Number(regency.lon))
    );
    const center = withCoords.length
      ? [
          withCoords.reduce((sum, regency) => sum + Number(regency.lat), 0) / withCoords.length,
          withCoords.reduce((sum, regency) => sum + Number(regency.lon), 0) / withCoords.length
        ]
      : null;
    const spots = hotspots.filter(
      hotspot => String(hotspot.province || '').toLowerCase() === name
    );
    const stations = airQuality.filter(
      station => String(station.province || '').toLowerCase() === name
    );
    const worst = stations.reduce(
      (current, station) => (!current || station.aqi > current.aqi ? station : current),
      null
    );
    const mountains = volcanoes.filter(volcano => {
      const value = String(volcano.province || '').toLowerCase();
      return value.includes(name) || name.includes(value.split('/')[0].trim());
    });

    return {
      regencies,
      center,
      spots: spots.length,
      stations: stations.length,
      worst,
      mountains: mountains.length
    };
  }, [selectedProvince, hotspots, airQuality, volcanoes]);

  useEffect(() => {
    if (!selectedProvince) {
      setFlyTo({ lat: -2.5489, lon: 118.0149, zoom: 5 });
      return;
    }
    if (provinceInfo?.center) {
      setFlyTo({
        lat: provinceInfo.center[0],
        lon: provinceInfo.center[1],
        zoom: 7
      });
    }
  }, [provinceCode]);

  const togglePanel = () => {
    setPanelHidden(value => !value);
    setTimeout(() => window.dispatchEvent(new Event('resize')), 280);
  };

  const availableDates = useMemo(() => {
    const set = new Set();
    hotspots.forEach(hotspot => {
      if (hotspot.acqDate) set.add(hotspot.acqDate);
    });
    return [...set].sort().reverse();
  }, [hotspots]);

  const bounds = useMemo(() => ({
    min: availableDates.length ? availableDates[availableDates.length - 1] : null,
    max: availableDates.length ? availableDates[0] : null
  }), [availableDates]);

  const rangeStart = range.start || bounds.min;
  const rangeEnd = range.end || bounds.max;

  const visibleHotspots = useMemo(() => {
    return hotspots.filter(hotspot => {
      if (rangeStart && hotspot.acqDate && hotspot.acqDate < rangeStart) return false;
      if (rangeEnd && hotspot.acqDate && hotspot.acqDate > rangeEnd) return false;
      if (selectedProvince) {
        const name = selectedProvince.name.toLowerCase();
        if (hotspot.province) {
          if (String(hotspot.province).toLowerCase() !== name) return false;
        } else if (selectedProvince.island && hotspot.island) {
          if (hotspot.island !== selectedProvince.island) return false;
        }
      }
      return true;
    });
  }, [hotspots, rangeStart, rangeEnd, selectedProvince]);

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
            flyToCoord={flyTo}
            onSelectItem={(type, data) => setSelected({ type, data })}
            onCursorMove={setCoords}
            windService={windService}
            fitIndonesia
            mapPaddingLeft={320}
            externalDetail
            provinceGeoJSON={showProvinceBorders ? provinceGeo : null}
            onSelectProvince={selectProvinceByName}
          />
        )}
      </div>

      <aside className={`fs-map-panel ${panelOpen ? 'is-open' : ''} ${panelHidden ? 'is-hidden' : ''}`}>
        <div className="fs-map-panel__head">
          <div>
            <span className="fs-eyebrow">PETA RISIKO</span>
            <h1>Peta pemantauan</h1>
          </div>
          <div className="fs-map-panel__actions">
            <button
              type="button"
              className="fs-map-panel__collapse"
              onClick={togglePanel}
              aria-label="Sembunyikan panel"
            >
              <PanelLeftClose size={15} />
            </button>
          </div>
        </div>

        <div className="fs-map-stats">
          <div><strong>{formatNumber(visibleHotspots.length)}</strong><span>titik panas</span></div>
          <div><strong>{stats.worstAqi ?? '—'}</strong><span>AQI terburuk</span></div>
          <div><strong>{stats.volcanoesSiaga}</strong><span>gunung siaga</span></div>
        </div>

        <div className="fs-panel-section">
          <div className="fs-panel-title"><MapPin size={13} /> Wilayah</div>
          <select
            id="province-filter"
            className="fs-select"
            value={provinceCode}
            onChange={event => setProvinceCode(event.target.value)}
          >
            <option value="all">Semua provinsi</option>
            {provinces.map(province => (
              <option key={province.code} value={province.code}>{province.name}</option>
            ))}
          </select>
        </div>

        <div className="fs-panel-section">
          <div className="fs-panel-title"><CalendarDays size={13} /> Tanggal</div>
          <DateRangePicker
            start={rangeStart}
            end={rangeEnd}
            min={bounds.min}
            max={bounds.max}
            onChange={setRange}
          />
          {!availableDates.length && (
            <p className="fs-filter-hint">Belum ada tanggal yang tersedia di Azure Gold.</p>
          )}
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
            <button
              type="button"
              className={`fs-layer-toggle ${showProvinceBorders ? 'is-on' : ''}`}
              onClick={() => setShowProvinceBorders(value => !value)}
            >
              <span className="fs-layer-toggle__icon"><MapPin size={13} /></span>
              <span>Batas provinsi</span>
              <i />
            </button>
          </div>
        </div>

        <div className="fs-panel-section">
          <div className="fs-panel-title">Basemap</div>
          <div className="fs-basemap-list">
            {[
              { key: 'satellite', label: 'Satelit' },
              { key: 'light', label: 'Terang' },
              { key: 'dark', label: 'Gelap' },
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

        <div className="fs-map-legend-note">
          <span>Gunung api</span>
          {[1, 2, 3, 4].map(level => (
            <span key={level}>
              <i
                className="fs-volcano-dot"
                style={{ background: CONFIG.VOLCANO_LEVELS[level]?.color }}
              />
              {CONFIG.VOLCANO_LEVELS[level]?.short}
            </span>
          ))}
        </div>
      </aside>

      {panelHidden && (
        <button type="button" className="fs-map-panel-reopen" onClick={togglePanel}>
          <PanelLeftOpen size={15} /> Panel
        </button>
      )}

      {selectedProvince && provinceInfo && !selected && (
        <aside className="fs-province-card">
          <button
            type="button"
            className="fs-province-card__close"
            onClick={() => setProvinceCode('all')}
            aria-label="Tutup ringkasan provinsi"
          >
            <X size={14} />
          </button>
          <span className="fs-eyebrow">{selectedProvince.island}</span>
          <h2>{selectedProvince.name}</h2>
          <div className="fs-province-card__stats">
            <div>
              <Flame size={13} />
              <strong>{formatNumber(provinceInfo.spots)}</strong>
              <span>titik panas</span>
            </div>
            <div>
              <Wind size={13} />
              <strong>{provinceInfo.worst?.aqi ?? '—'}</strong>
              <span>AQI terburuk</span>
            </div>
            <div>
              <Mountain size={13} />
              <strong>{provinceInfo.mountains}</strong>
              <span>gunung api</span>
            </div>
          </div>
          <p>
            {provinceInfo.regencies.length} kabupaten/kota · {provinceInfo.stations} stasiun udara
            {provinceInfo.spots === 0 && hotspots.some(hotspot => !hotspot.province)
              ? ' · hotspot live tidak memuat provinsi'
              : ''}
          </p>
          <RiskScoreCard
            provinceCode={selectedProvince.code}
            provinceName={selectedProvince.name}
          />
          <Link to={`/wilayah?province=${selectedProvince.code}`}>
            Lihat detail wilayah <ArrowRight size={13} />
          </Link>
        </aside>
      )}

      {selected && (
        <aside className="fs-detail-panel">
          <button className="fs-detail-panel__close" onClick={() => setSelected(null)} aria-label="Tutup detail">
            <X size={18} />
          </button>
          {selected.type === 'volcano' && (() => {
            const volcano = selected.data;
            const fields = volcanoFields(volcano);
            const updated = formatDateTime(volcano.updatedAt);
            return (
              <>
                <span className={`fs-status-badge level-${volcano.level}`}>{volcano.statusText}</span>
                <h2>{volcano.name}</h2>
                <p className="fs-detail-panel__sub">{volcano.province}</p>

                {fields.length > 0 && (
                  <div className="fs-detail-grid">
                    {fields.map(field => (
                      <div key={field.label}>
                        <span>{field.label}</span>
                        <b>{field.value}</b>
                      </div>
                    ))}
                  </div>
                )}

                {volcano.activitySummary && (
                  <p className="fs-detail-panel__text">{volcano.activitySummary}</p>
                )}

                {volcano.recommendation && (
                  <div className="fs-recommendation">
                    <strong>Rekomendasi</strong>
                    <p>{volcano.recommendation}</p>
                  </div>
                )}

                {!volcano.activitySummary && !volcano.recommendation && (
                  <p className="fs-detail-panel__text">
                    Rincian aktivitas dan rekomendasi resmi tersedia di laporan MAGMA.
                  </p>
                )}

                {updated && (
                  <p className="fs-detail-panel__meta">Status diperbarui {updated}</p>
                )}

                {volcano.detailUrl && (
                  <a
                    className="fs-detail-panel__link"
                    href={volcano.detailUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Laporan resmi MAGMA <ArrowRight size={13} />
                  </a>
                )}
              </>
            );
          })()}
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
                <div><span>Sumber</span><b>{selected.data.source || 'Azure Gold'}</b></div>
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
        <Link to={embedded ? '/dashboard/data' : '/risiko'}>
          {embedded ? 'Lihat tabel data' : 'Lihat prediksi risiko'} <ArrowRight size={13} />
        </Link>
      </div>
    </div>
  );
}
