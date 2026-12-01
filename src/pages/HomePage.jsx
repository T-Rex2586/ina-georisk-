import React, { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Activity } from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';
import MapContainer from '../components/MapContainer';

function formatNumber(value) {
  return new Intl.NumberFormat('id-ID').format(value);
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
    isAzure
  } = useEnvironment();
  const navigate = useNavigate();

  const layers = {
    hotspots: true,
    volcanoes: true,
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
          <h1>Pemantauan Lingkungan</h1>
          <p className="fs-hero__sub">
            Ringkasan titik panas, kualitas udara, dan gunung api.
          </p>
          <div className="fs-hero__actions">
            <Link to="/peta" className="fs-btn">
              Lihat Peta Risiko <ArrowRight size={16} />
            </Link>
          </div>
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
              <h2>Titik panas, dalam satu pandangan.</h2>
              <p>
                Hotspot satelit, kualitas udara, dan status wilayah dipetakan bersama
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
                <b>{isAzure ? 'Azure Gold' : 'Azure belum tersedia'}</b>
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
                    baseMap="satellite"
                    flyToCoord={null}
                    onSelectItem={() => navigate('/peta')}
                    onCursorMove={() => {}}
                    windService={windService}
                    fitIndonesia
                    externalDetail
                  />
                )}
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

              <p className="fs-sebaran__note">
                Angka dihitung dari data yang sedang dimuat, bukan estimasi luas terbakar.
              </p>
            </aside>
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
              <p>Cek sebaran hotspot dan FRP di sekitar wilayahmu sebelum beraktivitas di luar.</p>
            </div>
            <div>
              <b>02</b>
              <h3>Lindungi diri dari asap</h3>
              <p>
                Saat AQI memburuk: tutup jendela, kurangi aktivitas luar, dan pakai masker.
                Anak, lansia, dan penderita asma lebih rentan.
              </p>
            </div>
            <div>
              <b>03</b>
              <h3>Lapor & ikuti info resmi</h3>
              <p>
                Melihat api atau asap tebal? Jangan mendekat. Laporkan ke BPBD setempat
                atau 112, lalu ikuti arahan resmi.
              </p>
            </div>
          </div>
          <p className="fs-cegah__note">
            FireSense adalah alat bantu, bukan pengganti peringatan resmi BMKG, PVMBG, atau BPBD.
          </p>
        </div>
      </section>
    </div>
  );
}
