import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Flame,
  Wind,
  Mountain,
  Activity,
  ArrowRight,
  Database,
  ShieldAlert
} from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';
import { CONFIG } from '../config/constants';
import ModelMetaPanel from '../components/ModelMetaPanel';

function formatNumber(value) {
  return new Intl.NumberFormat('id-ID').format(value);
}

function formatTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(value);
}

export default function DashboardHomePage() {
  const {
    hotspots,
    airQuality,
    volcanoes,
    stats,
    isDemo,
    isAzure,
    loading,
    lastUpdated
  } = useEnvironment();

  const islandSummary = useMemo(() => {
    const counts = {};
    hotspots.forEach(hotspot => {
      const key = hotspot.island || 'Lainnya';
      counts[key] = (counts[key] || 0) + 1;
    });
    const max = Math.max(1, ...Object.values(counts));
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, value]) => ({ name, value, percent: Math.round((value / max) * 100) }));
  }, [hotspots]);

  const topAqi = useMemo(
    () => [...airQuality].sort((a, b) => b.aqi - a.aqi).slice(0, 6),
    [airQuality]
  );

  const activeVolcanoes = useMemo(
    () => volcanoes.filter(volcano => volcano.level >= 3).sort((a, b) => b.level - a.level),
    [volcanoes]
  );

  return (
    <div className="fs-dash-page">
      <div className="fs-dash-kpis">
        <div className="fs-dash-kpi">
          <Flame size={18} />
          <span>Titik panas 24 jam</span>
          <strong>{loading ? '…' : formatNumber(stats.hotspots24h)}</strong>
          <small>{isAzure ? 'Azure Gold' : 'Azure belum tersedia'}</small>
        </div>
        <div className="fs-dash-kpi">
          <Wind size={18} />
          <span>AQI terburuk</span>
          <strong>{loading ? '…' : stats.worstAqi ?? '—'}</strong>
          <small>{stats.worstAqiStation?.name || 'Belum tersedia'}</small>
        </div>
        <div className="fs-dash-kpi">
          <Mountain size={18} />
          <span>Gunung siaga+</span>
          <strong>{loading ? '…' : stats.volcanoesSiaga}</strong>
          <small>dari {stats.volcanoesWatched} dipantau</small>
        </div>
        <div className="fs-dash-kpi">
          <Activity size={18} />
          <span>Stasiun udara</span>
          <strong>{loading ? '…' : stats.stations}</strong>
          <small>Azure Gold</small>
        </div>
      </div>

      <div className="fs-dash-grid">
        <section className="fs-dash-panel fs-dash-panel--wide">
          <div className="fs-dash-panel__head">
            <div>
              <span className="fs-eyebrow">SEBARAN</span>
              <h2>Titik panas per pulau</h2>
            </div>
            <Link to="/dashboard/peta" className="fs-text-link">
              Buka peta <ArrowRight size={14} />
            </Link>
          </div>
          <div className="fs-dash-bars">
            {islandSummary.length === 0 ? (
              <p className="fs-data-bars-empty">Belum ada data pulau.</p>
            ) : islandSummary.map(item => (
              <div className="fs-dash-bar" key={item.name}>
                <span>{item.name}</span>
                <div><i style={{ width: `${item.percent}%` }} /></div>
                <b>{formatNumber(item.value)}</b>
              </div>
            ))}
          </div>
        </section>

        <section className="fs-dash-panel">
          <div className="fs-dash-panel__head">
            <div>
              <span className="fs-eyebrow">STATUS DATA</span>
              <h2>Sumber & pembaruan</h2>
            </div>
          </div>
          <div className="fs-dash-status-list">
            <div><Database size={15} /><span>Azure Gold</span><b>Semua data monitoring</b></div>
            <div><Wind size={15} /><span>Open-Meteo</span><b>Pipeline sumber cuaca & AQI</b></div>
            <div><ShieldAlert size={15} /><span>MAGMA / PVMBG</span><b>Gunung api</b></div>
          </div>
          <div className="fs-dash-updated">
            <span>Pembaruan terakhir</span>
            <strong>{formatTime(lastUpdated)}</strong>
            <small>{isAzure ? 'Data dari Azure Gold.' : 'Data Azure Gold belum tersedia.'}</small>
          </div>
        </section>

        <section className="fs-dash-panel">
          <div className="fs-dash-panel__head">
            <div>
              <span className="fs-eyebrow">UDARA</span>
              <h2>AQI tertinggi</h2>
            </div>
            <Link to="/dashboard/data" className="fs-text-link">
              Lihat data <ArrowRight size={14} />
            </Link>
          </div>
          <div className="fs-dash-table">
            <div className="fs-dash-table__head">
              <span>Kota</span><span>AQI</span><span>Kategori</span>
            </div>
            {topAqi.map(station => (
              <div className="fs-dash-table__row" key={station.id}>
                <span>{station.name}</span>
                <b>{station.aqi}</b>
                <em>{station.category}</em>
              </div>
            ))}
            {topAqi.length === 0 && <p className="fs-data-bars-empty">Belum ada data AQI.</p>}
          </div>
        </section>

        <section className="fs-dash-panel fs-dash-panel--wide">
          <div className="fs-dash-panel__head">
            <div>
              <span className="fs-eyebrow">VULKANIK</span>
              <h2>Gunung api siaga & awas</h2>
            </div>
          </div>
          <div className="fs-dash-volcanoes">
            {activeVolcanoes.slice(0, 6).map(volcano => {
              const level = CONFIG.VOLCANO_LEVELS[volcano.level];
              return (
                <div className="fs-dash-volcano" key={volcano.id}>
                  <span className="fs-dash-volcano__level" style={{ color: level?.color }}>
                    {level?.short || 'Siaga'}
                  </span>
                  <div>
                    <strong>{volcano.name}</strong>
                    <small>{volcano.province}</small>
                  </div>
                  <span className="fs-dash-volcano__ash">
                    {volcano.ashColumnMeters ? `${formatNumber(volcano.ashColumnMeters)} m` : '—'}
                  </span>
                </div>
              );
            })}
            {activeVolcanoes.length === 0 && <p className="fs-data-bars-empty">Tidak ada gunung siaga.</p>}
          </div>
        </section>

        <ModelMetaPanel />
      </div>
    </div>
  );
}
