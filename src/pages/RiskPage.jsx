import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CircleDashed,
  Gauge,
  RefreshCw,
  ShieldAlert,
  X
} from 'lucide-react';
import { useMlRisk } from '../hooks/useMlRisk';
import { useAuth } from '../context/AuthContext';
import RiskTrendChart from '../components/RiskTrendChart';
import RiskScoreCard from '../components/RiskScoreCard';
import RiskFeatureSeriesChart from '../components/RiskFeatureSeriesChart';
import MlPredictPanel from '../components/MlPredictPanel';
import { featureLabel, HORIZON_LABEL } from '../config/mlFeatureLabels';

const TIER_META = {
  SIAGA: { label: 'Siaga', color: '#e5484d' },
  WASPADA: { label: 'Waspada', color: '#f59e0b' },
  NORMAL: { label: 'Normal', color: '#10b981' }
};

const HISTORY_DAYS = 30;

function tierMeta(tier, flag) {
  const key = String(tier || '').toUpperCase();
  return TIER_META[key] || (flag ? TIER_META.SIAGA : TIER_META.NORMAL);
}

function formatDate(value) {
  if (!value) return null;
  const text = String(value);
  const date = new Date(text.includes('T') ? text : `${text}T00:00:00`);
  if (Number.isNaN(date.getTime())) return text;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

function formatProbability(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return `${(Number(value) * 100).toFixed(1)}%`;
}

function formatMetric(value) {
  if (!Number.isFinite(value)) return '—';
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(value < 1 ? 3 : 2);
}

function formatThreshold(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  return `≥ ${(Number(value) * 100).toFixed(0)}%`;
}

export default function RiskPage() {
  const { isAuthenticated, hasRole } = useAuth();
  const [selectedProvince, setSelectedProvince] = useState(null);
  const [tierFilter, setTierFilter] = useState('ALL');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const canManualPredict = isAuthenticated && hasRole('admin');
  const mlRisk = useMlRisk({
    province: selectedProvince === 'ALL' ? null : selectedProvince,
    historyDays: HISTORY_DAYS
  });

  const rows = useMemo(() => {
    const items = mlRisk.latest?.items || [];
    return [...items].sort(
      (a, b) => (Number(b.probability) || 0) - (Number(a.probability) || 0)
    );
  }, [mlRisk.latest]);

  useEffect(() => {
    if (!selectedProvince && rows.length > 0) {
      setSelectedProvince(rows[0].province);
    }
  }, [rows, selectedProvince]);

  useEffect(() => {
    if (!manualOpen || !canManualPredict) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setManualOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [manualOpen, canManualPredict]);

  const latest = mlRisk.latest;
  const topk = latest?.topk || {};
  const validDate = latest?.validDate ? formatDate(latest.validDate) : null;
  const modelVersion = latest?.modelVersion || mlRisk.meta?.version || null;
  const hasProvince = Boolean(selectedProvince && selectedProvince !== 'ALL');
  const provinceOptions = useMemo(
    () => [...rows].sort((a, b) => a.province.localeCompare(b.province)),
    [rows]
  );
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      const tier = String(row.tier || '').toUpperCase();
      if (tierFilter !== 'ALL' && tier !== tierFilter) return false;
      if (needle && !String(row.province || '').toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [rows, tierFilter, query]);
  const maxProbability =
    filteredRows.reduce(
      (max, row) => Math.max(max, Number(row.probability) || 0),
      0
    ) || 0.01;
  const siagaCount = rows.filter(
    (row) => String(row.tier || '').toUpperCase() === 'SIAGA'
  ).length;
  const waspadaCount = rows.filter(
    (row) => String(row.tier || '').toUpperCase() === 'WASPADA'
  ).length;
  const riskyCount = siagaCount + waspadaCount;
  const average = rows.length
    ? rows.reduce((sum, row) => sum + (Number(row.probability) || 0), 0) / rows.length
    : null;
  const visibleRows = showAll ? filteredRows : filteredRows.slice(0, 5);

  const resetFilters = () => {
    setSelectedProvince(rows[0]?.province || null);
    setTierFilter('ALL');
    setQuery('');
    setShowAll(false);
  };

  return (
    <div className="fs-page fs-risk-page">
      <div className="fs-container">
        <section className="fs-risk-hero">
          <div className="fs-risk-hero__content">
            <h1>Peluang risiko kebakaran <em>per wilayah.</em></h1>
          </div>
          <div className="fs-risk-hero__side">
            <span className={`fs-risk-status ${latest ? 'is-live' : 'is-off'}`}>
              <i /> {latest ? 'MODEL ML' : 'MODEL BELUM AKTIF'}
            </span>
            {validDate && <span className="fs-risk-date">Snapshot {validDate}</span>}
          </div>
        </section>

        <div className="fs-risk-toolbar">
          <label className="fs-risk-filter">
            <span>Provinsi</span>
            <select
              className="fs-select"
              value={selectedProvince || 'ALL'}
              onChange={(event) => setSelectedProvince(event.target.value)}
              disabled={!rows.length}
            >
              <option value="ALL">Semua provinsi</option>
              {provinceOptions.map((row) => (
                <option key={row.province} value={row.province}>
                  {row.province}
                </option>
              ))}
            </select>
          </label>
          <label className="fs-risk-filter">
            <span>Tier</span>
            <select
              className="fs-select"
              value={tierFilter}
              onChange={(event) => setTierFilter(event.target.value)}
            >
              <option value="ALL">Semua tier</option>
              <option value="SIAGA">Siaga</option>
              <option value="WASPADA">Waspada</option>
              <option value="NORMAL">Normal</option>
            </select>
          </label>
          <label className="fs-risk-filter fs-risk-filter--search">
            <span>Cari provinsi</span>
            <input
              className="fs-risk-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Nama provinsi"
            />
          </label>
          <div className="fs-risk-toolbar__actions">
            <button type="button" className="fs-risk-rank__more" onClick={resetFilters}>
              Reset
            </button>
          </div>
          <div className="fs-risk-toolbar__meta">
            <span>
              {filteredRows.length} dari {rows.length} provinsi
            </span>
            <span>Data {validDate || '—'}</span>
          </div>
        </div>

        {!mlRisk.enabled ? (
          <section className="fs-prediction-empty">
            <div className="fs-prediction-empty__icon"><BrainCircuit size={30} /></div>
            <div>
              <h2>Model ML belum aktif.</h2>
              <p>
                Halaman ini menampilkan keluaran model prediksi. Aktifkan slot
                MLOps atau coba lagi nanti.
              </p>
              <Link to="/tentang" className="fs-text-link">
                Baca metodologi dan keterbatasan <ArrowRight size={14} />
              </Link>
            </div>
          </section>
        ) : mlRisk.loading && !latest ? (
          <section className="fs-prediction-empty">
            <div className="fs-prediction-empty__icon"><CircleDashed size={30} /></div>
            <div>
              <h2>Memuat prediksi risiko…</h2>
              <p>Menunggu respons model melalui <code>/api/ml/risk/latest</code>.</p>
            </div>
          </section>
        ) : !latest || rows.length === 0 ? (
          <section className="fs-prediction-empty">
            <div className="fs-prediction-empty__icon"><CircleDashed size={30} /></div>
            <div>
              <h2>Prediksi belum tersedia.</h2>
              <p>{mlRisk.error || 'Endpoint prediksi ML belum merespons.'}</p>
              <button
                type="button"
                className="fs-risk-rank__more"
                onClick={mlRisk.reload}
              >
                <RefreshCw size={13} /> Coba lagi
              </button>
            </div>
          </section>
        ) : (
          <>
            <div className="fs-risk-kpis" id="prediksi-ringkasan">
              <div>
                <ShieldAlert size={16} />
                <span>Provinsi berisiko</span>
                <strong>{riskyCount}</strong>
                <small className="fs-risk-kpi__hint">Tier Siaga/Waspada</small>
              </div>
              <div>
                <Gauge size={16} />
                <span>Rata-rata peluang</span>
                <strong>{average === null ? '—' : formatProbability(average)}</strong>
                <small className="fs-risk-kpi__hint">
                  {rows.length} provinsi · tertinggi{' '}
                  {rows[0] ? formatProbability(rows[0].probability) : '—'}
                </small>
              </div>
              <div>
                <AlertTriangle size={16} />
                <span>Tier Siaga</span>
                <strong>{siagaCount}</strong>
                <small className="fs-risk-kpi__hint">
                  {formatThreshold(topk.min_probability_siaga) || 'Ambang model'}
                </small>
              </div>
              <div>
                <Activity size={16} />
                <span>Tier Waspada</span>
                <strong>{waspadaCount}</strong>
                <small className="fs-risk-kpi__hint">
                  {formatThreshold(topk.min_probability_waspada) || 'Ambang model'}
                </small>
              </div>
            </div>

            <div className="fs-risk-layout">
              <section className="fs-risk-rank" id="prediksi-peringkat">
                <div className="fs-risk-rank__head">
                  <h2>Peringkat peluang risiko</h2>
                  <span>
                    {filteredRows.length} dari {rows.length} provinsi
                  </span>
                </div>
                <div className="fs-risk-rank__legend">
                  <span>Wilayah</span>
                  <span>Peluang</span>
                  <span>Tier</span>
                </div>
                {visibleRows.length > 0 ? (
                  <div className={`fs-risk-rank__list ${showAll ? 'is-scrollable' : ''}`}>
                    {visibleRows.map((row, index) => {
                      const tier = tierMeta(row.tier, row.flag);
                      const isSelected = row.province === selectedProvince;
                      const width = Math.max(
                        2,
                        Math.min(
                          100,
                          ((Number(row.probability) || 0) / maxProbability) * 100
                        )
                      );
                      return (
                        <div
                          className={`fs-risk-rank__row ${isSelected ? 'is-selected' : ''}`}
                          key={row.province}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedProvince(row.province)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setSelectedProvince(row.province);
                            }
                          }}
                        >
                          <em>{String(index + 1).padStart(2, '0')}</em>
                          <div className="fs-risk-rank__name-wrap">
                            <button
                              type="button"
                              className="fs-risk-rank__name"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedProvince(row.province);
                              }}
                            >
                              {row.province}
                            </button>
                            {row.drivers?.length > 0 && (
                              <span className="fs-risk-rank__drivers">
                                {row.drivers.slice(0, 2).map(featureLabel).join(' · ')}
                              </span>
                            )}
                          </div>
                          <div className="fs-risk-rank__bar">
                            <i style={{ width: `${width}%`, background: tier.color }} />
                          </div>
                          <b style={{ color: tier.color }}>
                            {formatProbability(row.probability)}
                          </b>
                          <small style={{ color: tier.color, borderColor: tier.color }}>
                            {tier.label}
                          </small>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="fs-risk-trend__empty">
                    Tidak ada provinsi yang cocok dengan filter.
                  </p>
                )}
                {filteredRows.length > 5 && (
                  <button
                    type="button"
                    className="fs-risk-rank__more"
                    onClick={() => setShowAll((value) => !value)}
                  >
                    {showAll
                      ? 'Tampilkan 5 teratas'
                      : `Tampilkan semua (${filteredRows.length} provinsi)`}
                  </button>
                )}
              </section>

              <section className="fs-risk-trend fs-risk-detail">
                <div className="fs-risk-trend__head">
                  <div>
                    <span className="fs-eyebrow">DETAIL PROVINSI</span>
                    <h2>{hasProvince ? selectedProvince : 'Pilih provinsi'}</h2>
                  </div>
                  {hasProvince && (
                    <span>
                      {formatProbability(
                        rows.find((row) => row.province === selectedProvince)
                          ?.probability
                      )}
                    </span>
                  )}
                </div>
                {hasProvince ? (
                  <RiskScoreCard
                    provinceCode={selectedProvince}
                    provinceName={selectedProvince}
                    showEmptyState
                    variant="prediction"
                    className="fs-risk-detail__card"
                  />
                ) : (
                  <p className="fs-risk-trend__empty">
                    Pilih provinsi di filter atau klik baris ranking.
                  </p>
                )}
              </section>
            </div>

            {hasProvince ? (
              <div className="fs-risk-charts">
                <section className="fs-risk-trend" id="prediksi-tren">
                  <div className="fs-risk-trend__head">
                    <div>
                      <span className="fs-eyebrow">TREN PREDIKSI</span>
                      <h2>Tren {selectedProvince}</h2>
                    </div>
                    <span>{modelVersion || 'Model ML'}</span>
                  </div>
                  <RiskTrendChart
                    history={mlRisk.history}
                    province={selectedProvince}
                    loading={mlRisk.historyLoading}
                  />
                  <p className="fs-risk-chart-note">
                    Output model ML · 30 hari terakhir.
                  </p>
                </section>

                <section className="fs-risk-trend" id="prediksi-fitur">
                  <div className="fs-risk-trend__head">
                    <div>
                      <span className="fs-eyebrow">FITUR HARIAN</span>
                      <h2>Hotspot, FRP, dan bekas terbakar · {selectedProvince}</h2>
                    </div>
                    <span>{latest?.validDate || '—'}</span>
                  </div>
                  <RiskFeatureSeriesChart
                    province={selectedProvince}
                    endDate={latest?.validDate}
                    days={HISTORY_DAYS}
                  />
                  <p className="fs-risk-chart-note">
                    Data fitur Gold · 30 hari terakhir.
                  </p>
                </section>
              </div>
            ) : (
              <section className="fs-risk-trend">
                <p className="fs-risk-trend__empty">
                  Pilih provinsi untuk melihat tren dan fitur harian.
                </p>
              </section>
            )}
          </>
        )}

        <section className="fs-risk-model" id="prediksi-model">
          <div className="fs-risk-model__main">
            <span className="fs-eyebrow">MODEL</span>
            {mlRisk.meta ? (
              <>
                <h3>
                  {mlRisk.meta.version} · dilatih{' '}
                  {formatDate(mlRisk.meta.trainedAt) || '-'}
                </h3>
                <div className="fs-risk-model__metrics">
                  {mlRisk.meta.metrics.length > 0 ? (
                    mlRisk.meta.metrics.map((metric) => (
                      <span key={metric.key}>
                        <em>{metric.label}</em>
                        <b>{formatMetric(metric.value)}</b>
                      </span>
                    ))
                  ) : (
                    <span className="fs-soon">Metrik belum dilaporkan</span>
                  )}
                </div>
              </>
            ) : (
              <>
                <h3>Metadata model belum tersedia.</h3>
                <p>
                  Model sedang dimuat atau endpoint <code>/api/ml/model/meta</code>{' '}
                  belum merespons.
                </p>
                <span className="fs-soon">Menunggu model</span>
              </>
            )}
          </div>
          <div className="fs-risk-model__side">
            <span className="fs-eyebrow">RINGKASAN</span>
            <p className="fs-risk-model__features">
              Horizon {HORIZON_LABEL} · {mlRisk.meta?.allFeatures?.length || 0} fitur
              dari hotspot &amp; FRP, area terbakar, cuaca, dan kualitas udara.
            </p>
          </div>
        </section>

        {canManualPredict && (
          <section className="fs-risk-manual-card">
            <div>
              <span className="fs-eyebrow">PREDIKSI MANUAL</span>
              <h2>Uji model dengan 34 fitur</h2>
              <p>
                Kirim satu baris fitur ke <code>/api/ml/predict</code>. Panel dibuka di
                modal supaya halaman tetap ringkas.
              </p>
            </div>
            <button
              type="button"
              className="fs-risk-manual-card__btn"
              onClick={() => setManualOpen(true)}
            >
              Buka prediksi manual
            </button>
          </section>
        )}

        <div className="fs-prediction-disclaimer">
          <ShieldAlert size={18} />
          <p>
            Prediksi adalah alat bantu kewaspadaan, bukan kepastian terjadinya
            kebakaran dan bukan peringatan resmi. Ikuti selalu arahan BMKG, PVMBG,
            dan BPBD setempat.
          </p>
        </div>

        {canManualPredict && manualOpen && createPortal(
          <div
            className="fs-risk-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="prediksi-manual-title"
          >
            <div
              className="fs-risk-modal__backdrop"
              onClick={() => setManualOpen(false)}
              aria-hidden="true"
            />
            <div className="fs-risk-modal__panel">
              <header className="fs-risk-modal__head">
                <div>
                  <span className="fs-eyebrow">PREDIKSI MANUAL</span>
                  <h2 id="prediksi-manual-title">POST /api/ml/predict</h2>
                  <p>
                    Isi fitur lalu kirim. Function key tetap di server dan tidak
                    pernah dikirim ke browser.
                  </p>
                </div>
                <button
                  type="button"
                  className="fs-risk-modal__close"
                  onClick={() => setManualOpen(false)}
                  aria-label="Tutup prediksi manual"
                >
                  <X size={18} />
                </button>
              </header>
              <div className="fs-risk-modal__body">
                <MlPredictPanel
                  features={mlRisk.meta?.allFeatures || []}
                  modelVersion={mlRisk.meta?.version}
                />
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>
    </div>
  );
}
