import React, { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Activity, Flame, Wind, MapPinned } from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';
import MapContainer from '../components/MapContainer';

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

function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(value);
}

export default function HomePage() {
  const {
    airQuality,
    hotspots,
    windStations,
    weatherStations,
    volcanoes,
    windService,
    stats,
    loading,
    isDemo,
    lastUpdated
  } = useEnvironment();
  const navigate = useNavigate();

  const layers = {
    hotspots: true,
    volcanoes: true,
    ashPlumes: false,
    windVectors: false,
    airQuality: true,
    weather: false,
    so2: false,
    clouds: false
  };

  const islandSummary = useMemo(() => {
    const counts = {};
    hotspots.forEach(hotspot => {
      const key = hotspot.island || 'Lainnya';
      counts[key] = (counts[key] || 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
  }, [hotspots]);

  const topIsland = islandSummary[0];
  const topCount = topIsland ? topIsland[1] : 1;

  return (
    <div className="fs-home">
      <section className="fs-hero">
        <div className="fs-hero__overlay" />
        <div className="fs-hero__glow" />
        <div className="fs-hero__content">
          <p className="fs-hero__lead">Kenali yang terbakar, lindungi yang tersisa.</p>
          <h1>Karhutla Indonesia</h1>
          <p className="fs-hero__sub">
            Ringkasan titik panas, kualitas udara, dan gunung api · {formatDate(lastUpdated)}
          </p>
          <div className="fs-hero__actions">
            <Link to="/peta" className="fs-btn">
              Lihat Peta Risiko <ArrowRight size={16} />
            </Link>
            <Link to="/data" className="fs-hero__more">
              Jelajahi Data <ArrowRight size={14} />
            </Link>
          </div>
          <div className="fs-hero__meta">
            <span className={`fs-mode-dot ${isDemo ? 'is-demo' : 'is-live'}`} />
            {isDemo ? 'Data cadangan' : 'Data live'}
          </div>
        </div>

        <div className="fs-hero__sources">
          <span>SUMBER</span>
          <b>NASA FIRMS</b>
          <b>OPEN-METEO</b>
          <b>PVMBG</b>
        </div>

        <aside className="fs-hero__status">
          <div className="fs-hero__status-head">
            <span>Hari ini</span>
            <b>Ringkasan</b>
          </div>
          <div className="fs-hero__status-row">
            <span>Titik panas 24 jam</span>
            <strong>{loading ? '…' : formatNumber(stats.hotspots24h)}</strong>
          </div>
          <div className="fs-hero__status-row">
            <span>AQI terburuk</span>
            <strong>{loading ? '…' : stats.worstAqi ?? '—'}</strong>
          </div>
          <div className="fs-hero__status-row">
            <span>Gunung siaga</span>
            <strong>{loading ? '…' : stats.volcanoesSiaga}</strong>
          </div>
          <Link to="/peta" className="fs-hero__status-link">
            Buka peta lengkap <ArrowRight size={13} />
          </Link>
        </aside>
      </section>

      <section className="fs-sebaran" id="sebaran">
        <div className="fs-container">
          <div className="fs-sebaran__head">
            <div className="fs-infographic-head">
              <span className="fs-eyebrow">PETA SEBARAN</span>
              <h2>Api terlihat dari angkasa.</h2>
              <p>
                Titik panas satelit dipetakan bersama kualitas udara dan status wilayah,
                supaya kondisi terbaca tanpa menebak.
              </p>
            </div>
            <Link to="/peta" className="fs-btn fs-btn--ghost">
              Buka peta penuh <ArrowRight size={15} />
            </Link>
          </div>

          <div className="fs-sebaran__grid">
            <div className="fs-sebaran__map">
              <div className="fs-sebaran__maphead">
                <span>Peta risiko nasional</span>
                <b>{isDemo ? 'Cadangan' : 'Live'}</b>
              </div>
              <div className="fs-sebaran__canvas">
                {loading ? (
                  <div className="fs-map-loading">
                    <Activity size={22} />
                    <span>Menyiapkan peta…</span>
                  </div>
                ) : (
                  <MapContainer
                    volcanoes={volcanoes}
                    airQuality={airQuality}
                    hotspots={hotspots}
                    windStations={windStations}
                    weatherStations={weatherStations}
                    layers={layers}
                    baseMap="dark"
                    flyToCoord={null}
                    onSelectItem={() => navigate('/peta')}
                    onCursorMove={() => {}}
                    windService={windService}
                    fitIndonesia
                    externalDetail
                  />
                )}
              </div>
              <div className="fs-sebaran__mapfoot">
                <span>{formatNumber(stats.hotspotsTotal)} titik terpetakan · NASA FIRMS</span>
                <Link to="/peta">Perbesar <ArrowRight size={12} /></Link>
              </div>
            </div>

            <aside className="fs-sebaran__side">
              <span className="fs-sebaran__side-label">Tiga wilayah teratas</span>

              {islandSummary.length > 0 ? (
                <div className="fs-sebaran__ranks">
                  {islandSummary.map(([name, count], index) => (
                    <div className="fs-sebaran__rank" key={name}>
                      <div className="fs-sebaran__rank-top">
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        <b>{name}</b>
                        <em>{formatNumber(count)}</em>
                      </div>
                      <div className="fs-sebaran__bar">
                        <i style={{ width: `${Math.round((count / topCount) * 100)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="fs-sebaran__empty">Data sebaran belum tersedia.</p>
              )}

              <div className="fs-sebaran__legend">
                <span><i className="is-hotspot" /> Titik panas</span>
                <span><i className="is-air" /> Kualitas udara</span>
                <span><i className="is-volcano" /> Gunung api</span>
              </div>

              <div className="fs-sebaran__total">
                <span>Total titik panas</span>
                <strong>{loading ? '…' : formatNumber(stats.hotspotsTotal)}</strong>
                <small>{isDemo ? 'Data cadangan' : 'Data live'} · diperbarui {formatTime(lastUpdated)}</small>
              </div>

              <p className="fs-sebaran__note">
                Angka dihitung dari data yang sedang dimuat, bukan estimasi luas terbakar.
              </p>
            </aside>
          </div>
        </div>
      </section>

      <section className="fs-fenomena" id="fenomena">
        <div className="fs-container">
          <div className="fs-infographic-head">
            <span className="fs-eyebrow">FENOMENA</span>
            <h2>Api, asap, dan cuaca saling terkait.</h2>
            <p>
              Tiga hal yang perlu dibaca bersamaan saat memantau risiko karhutla di Indonesia.
            </p>
          </div>

          <div className="fs-fenomena__grid">
            <article className="fs-fenomena__card">
              <span className="fs-fenomena__icon"><Flame size={20} /></span>
              <span className="fs-fenomena__label">PEMICU</span>
              <h3>Kekeringan & gambut</h3>
              <p>Kekeringan, angin kencang, dan lahan gambut membuat api cepat meluas.</p>
            </article>
            <article className="fs-fenomena__card">
              <span className="fs-fenomena__icon"><Wind size={20} /></span>
              <span className="fs-fenomena__label">DAMPAK</span>
              <h3>Udara memburuk</h3>
              <p>
                {stats.worstAqi ? `AQI terburuk ${stats.worstAqi} di ${stats.worstAqiStation?.name}.` : 'Data AQI belum tersedia.'}
                {' '}Asap dapat menyebar lintas wilayah.
              </p>
            </article>
            <article className="fs-fenomena__card">
              <span className="fs-fenomena__icon"><MapPinned size={20} /></span>
              <span className="fs-fenomena__label">SEBARAN</span>
              <h3>{topIsland ? topIsland[0] : 'Wilayah'}</h3>
              <p>
                {topIsland
                  ? `${formatNumber(topIsland[1])} titik panas terdeteksi pada data saat ini.`
                  : 'Data sebaran belum tersedia.'}
                {' '}Pantau wilayah lain lewat peta.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="fs-cegah" id="cegah">
        <div className="fs-container">
          <div className="fs-infographic-head">
            <span className="fs-eyebrow">CEGAH & PANTAU</span>
            <h2>Kenali lebih awal, bertindak lebih cepat.</h2>
          </div>
          <div className="fs-cegah__grid">
            <div>
              <b>01</b>
              <h3>Pantau titik panas</h3>
              <p>Lihat sebaran hotspot dan FRP pada peta interaktif.</p>
              <Link to="/peta">Buka peta <ArrowRight size={13} /></Link>
            </div>
            <div>
              <b>02</b>
              <h3>Cek kualitas udara</h3>
              <p>Bandingkan AQI dan polutan utama di kota pantau.</p>
              <Link to="/data">Lihat data <ArrowRight size={13} /></Link>
            </div>
            <div>
              <b>03</b>
              <h3>Akses dashboard</h3>
              <p>Ringkasan pemantauan untuk akses pemerintah yang terbatas.</p>
              <Link to="/dashboard">Masuk dashboard <ArrowRight size={13} /></Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
