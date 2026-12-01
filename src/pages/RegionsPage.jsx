import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, MapPin, Search, Mountain, Flame, Wind } from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';
import RiskScoreCard from '../components/RiskScoreCard';
import regionService from '../services/regionService';

function formatNumber(value) {
  return new Intl.NumberFormat('id-ID').format(value);
}

export default function RegionsPage() {
  const { hotspots, volcanoes, airQuality, isDemo, isAzure, loading } = useEnvironment();
  const provinces = useMemo(() => regionService.getAllProvinces(), []);
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [selectedCode, setSelectedCode] = useState(() => {
    const requested = searchParams.get('province');
    if (requested && provinces.some(province => String(province.code) === String(requested))) {
      return requested;
    }
    return provinces.find(province => province.name === 'Kalimantan Tengah')?.code || provinces[0]?.code || null;
  });

  useEffect(() => {
    const requested = searchParams.get('province');
    if (requested && provinces.some(province => String(province.code) === String(requested))) {
      setSelectedCode(requested);
    }
  }, [searchParams, provinces]);

  const filteredProvinces = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return provinces;
    return provinces.filter(province =>
      province.name.toLowerCase().includes(q) ||
      String(province.island || '').toLowerCase().includes(q)
    );
  }, [provinces, query]);

  const selectedProvince =
    provinces.find(province => province.code === selectedCode) || filteredProvinces[0] || null;

  const detail = useMemo(() => {
    if (!selectedProvince) return null;
    const regencies = regionService.getRegenciesByProvinceCode(selectedProvince.code);
    const districts = regencies.reduce((total, item) => total + (item.kecamatanCount || 0), 0);
    const villages = regencies.reduce((total, item) => total + (item.desaCount || 0), 0);
    const provinceName = selectedProvince.name.toLowerCase();
    const provinceHotspots = hotspots.filter(hotspot =>
      String(hotspot.province || '').toLowerCase() === provinceName
    );
    const provinceVolcanoes = volcanoes.filter(volcano => {
      const value = String(volcano.province || '').toLowerCase();
      return value.includes(provinceName) || provinceName.includes(value.split('/')[0].trim());
    });
    const provinceStations = airQuality.filter(station =>
      String(station.province || '').toLowerCase() === provinceName
    );

    return {
      regencies,
      districts,
      villages,
      hotspots: provinceHotspots.length,
      volcanoes: provinceVolcanoes.length,
      stations: provinceStations.length
    };
  }, [selectedProvince, hotspots, volcanoes, airQuality]);

  return (
    <div className="fs-page fs-regions-page">
      <div className="fs-container">
        <header className="fs-page-head">
          <div>
            <span className="fs-eyebrow">ANALISIS WILAYAH</span>
            <h1>Baca kondisi per wilayah.</h1>
            <p>
              Pilih provinsi untuk melihat data administratif, jumlah titik panas, gunung api,
              dan stasiun udara yang tersedia.
            </p>
          </div>
          <div className="fs-page-head__meta">
            <span className={`fs-data-tag ${isAzure ? 'is-live' : 'is-demo'}`}>
              {isAzure ? 'Azure Gold' : 'Azure belum tersedia'}
            </span>
            <span>34 provinsi · dataset 2012</span>
          </div>
        </header>

        <div className="fs-region-layout">
          <aside className="fs-region-list">
            <label className="fs-search fs-search--compact">
              <Search size={15} />
              <input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Cari provinsi…"
              />
            </label>

            <div className="fs-region-list__items">
              {filteredProvinces.map(province => (
                <button
                  key={province.code}
                  type="button"
                  className={`fs-region-item ${selectedProvince?.code === province.code ? 'is-active' : ''}`}
                  onClick={() => setSelectedCode(province.code)}
                >
                  <span>
                    <b>{province.name}</b>
                    <small>{province.island}</small>
                  </span>
                  <em>{regionService.getRegenciesByProvinceCode(province.code).length}</em>
                </button>
              ))}
            </div>
          </aside>

          <section className="fs-region-detail">
            {loading ? (
              <div className="fs-table-loading">Memuat data wilayah…</div>
            ) : !selectedProvince || !detail ? (
              <div className="fs-table-empty">
                <strong>Pilih provinsi</strong>
                <span>Data wilayah akan muncul di sini.</span>
              </div>
            ) : (
              <>
                <div className="fs-region-detail__head">
                  <div>
                    <span className="fs-eyebrow">{selectedProvince.island}</span>
                    <h2>{selectedProvince.name}</h2>
                  </div>
                  <Link to="/peta" className="fs-text-link">
                    Lihat di peta <ArrowRight size={14} />
                  </Link>
                </div>

                <div className="fs-region-metrics">
                  <div><Flame size={16} /><strong>{formatNumber(detail.hotspots)}</strong><span>titik panas</span></div>
                  <div><Mountain size={16} /><strong>{detail.volcanoes}</strong><span>gunung api</span></div>
                  <div><Wind size={16} /><strong>{detail.stations}</strong><span>stasiun udara</span></div>
                  <div><MapPin size={16} /><strong>{detail.regencies.length}</strong><span>kabupaten/kota</span></div>
                </div>

                <RiskScoreCard
                  provinceCode={selectedProvince.code}
                  provinceName={selectedProvince.name}
                />

                <div className="fs-region-substats">
                  <div><span>Kecamatan</span><b>{formatNumber(detail.districts)}</b></div>
                  <div><span>Desa/kelurahan</span><b>{formatNumber(detail.villages)}</b></div>
                  <div><span>Sumber wilayah</span><b>Kemendagri / BPS 2012</b></div>
                </div>

                <div className="fs-region-table-head">
                  <h3>Kabupaten & kota</h3>
                  <span>{detail.regencies.length} wilayah</span>
                </div>
                <div className="fs-table-wrap fs-table-wrap--compact">
                  <table className="fs-table">
                    <thead>
                      <tr>
                        <th>Nama</th>
                        <th>Ibu kota</th>
                        <th>Kecamatan</th>
                        <th>Desa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.regencies.slice(0, 12).map(regency => (
                        <tr key={regency.code}>
                          <td>{regency.name}</td>
                          <td>{regency.capital || '—'}</td>
                          <td>{formatNumber(regency.kecamatanCount || 0)}</td>
                          <td>{formatNumber(regency.desaCount || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {detail.regencies.length > 12 && (
                  <p className="fs-data-note">Menampilkan 12 dari {detail.regencies.length} kabupaten/kota.</p>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
