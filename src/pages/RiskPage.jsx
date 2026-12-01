import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BrainCircuit,
  Cpu,
  Database,
  Flame,
  ShieldAlert,
  Wind
} from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';
import regionService from '../services/regionService';
import { fetchModelMeta, mlopsEnabled, RISK_LEVELS } from '../services/riskService';

const FLOW = [
  {
    icon: Database,
    title: 'Data privat',
    text: 'Titik panas, cuaca, kualitas udara, dan tutupan lahan disimpan di Azure Data Lake. Data mentah tidak pernah dikirim ke browser.'
  },
  {
    icon: Cpu,
    title: 'Pipeline',
    text: 'Azure Data Factory dan Synapse menyusun tabel Gold harian. Di lapisan ini pula fitur untuk model disiapkan.'
  },
  {
    icon: BrainCircuit,
    title: 'Skor risiko',
    text: 'Aturan ambang mengubah data menjadi skor 0–100 per provinsi. Model ML akan menggantikan perhitungan ini saat pipeline selesai.'
  },
  {
    icon: Wind,
    title: 'API publik',
    text: 'Azure Functions hanya mengirim skor dan ringkasan lewat /api. Halaman ini tidak punya akses ke penyimpanan.'
  }
];

function cleanName(value) {
  return String(value || '').toLowerCase().replace(/[^a-z]/g, '');
}

function formatScore(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : null;
}

function formatDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

function levelMeta(level) {
  const key = String(level || '').toLowerCase();
  return RISK_LEVELS[key] || null;
}

export default function RiskPage() {
  const { provinceRisk, nationalKpi, loading, isAzure, lastUpdated } = useEnvironment();
  const [meta, setMeta] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const provincesByKey = useMemo(() => {
    const map = new Map();
    regionService.getAllProvinces().forEach(province => {
      map.set(cleanName(province.name), province);
    });
    return map;
  }, []);

  useEffect(() => {
    if (!mlopsEnabled) return undefined;
    let active = true;
    fetchModelMeta().then(result => {
      if (active) setMeta(result);
    });
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => {
    return [...provinceRisk]
      .map(row => ({
        ...row,
        score: formatScore(row.compositeRiskScore),
        provinceCode: provincesByKey.get(cleanName(row.province))?.code || null
      }))
      .filter(row => row.score !== null)
      .sort((a, b) => b.score - a.score);
  }, [provinceRisk, provincesByKey]);

  const kpi = nationalKpi.length > 0 ? nationalKpi[nationalKpi.length - 1] : null;
  const dataDate = rows[0]?.date || null;
  const visibleRows = showAll ? rows : rows.slice(0, 10);

  return (
    <div className="fs-page fs-risk-page">
      <div className="fs-container">
        <header className="fs-page-head">
          <div>
            <span className="fs-eyebrow">RISIKO WILAYAH</span>
            <h1>Risiko per wilayah, dalam satu angka.</h1>
            <p>
              Skor 0–100 dihitung dari kepadatan titik panas, kekeringan, suhu, kelembapan,
              dan kualitas udara. Data mentahnya tetap di Azure; yang sampai ke sini hanya skornya.
            </p>
          </div>
          <div className="fs-page-head__meta">
            <span className={`fs-data-tag ${isAzure ? 'is-live' : 'is-demo'}`}>
              {isAzure ? 'Azure Gold' : 'Data Azure belum tersedia'}
            </span>
            {dataDate && <span>Data per {formatDate(dataDate)}</span>}
          </div>
        </header>

        {loading ? (
          <section className="fs-prediction-empty">
            <div className="fs-prediction-empty__icon"><BrainCircuit size={30} /></div>
            <div>
              <h2>Memuat skor risiko…</h2>
              <p>Menunggu respons dari <code>/api/province-risk</code>.</p>
            </div>
          </section>
        ) : rows.length === 0 ? (
          <section className="fs-prediction-empty">
            <div className="fs-prediction-empty__icon"><BrainCircuit size={30} /></div>
            <div>
              <h2>Skor risiko belum tersedia.</h2>
              <p>
                Tabel <code>analytics_province_risk_scorecard</code> belum terbentuk di Gold,
                atau API sedang tidak dapat dijangkau. Halaman ini tidak menampilkan angka
                perkiraan sebagai gantinya.
              </p>
              <Link to="/peta" className="fs-text-link">
                Lihat kondisi terkini di peta <ArrowRight size={14} />
              </Link>
            </div>
          </section>
        ) : (
          <>
            {kpi && (
              <div className="fs-risk-kpis">
                <div>
                  <Flame size={16} />
                  <span>Titik panas nasional</span>
                  <strong>{new Intl.NumberFormat('id-ID').format(kpi.totalHotspots)}</strong>
                </div>
                <div>
                  <Wind size={16} />
                  <span>AQI tertinggi</span>
                  <strong>{kpi.nationalMaxAqi}</strong>
                </div>
                <div>
                  <ShieldAlert size={16} />
                  <span>Provinsi AQI tidak sehat</span>
                  <strong>{kpi.provincesUnhealthyAqiCount}</strong>
                </div>
                <div>
                  <Database size={16} />
                  <span>Provinsi berskor</span>
                  <strong>{rows.length}</strong>
                </div>
              </div>
            )}

            <section className="fs-risk-rank">
              <div className="fs-risk-rank__head">
                <h2>Peringkat provinsi</h2>
                <span>Diurutkan dari risiko tertinggi</span>
              </div>
              <div className="fs-risk-rank__legend">
                <span>Wilayah</span>
                <span>Skor komposit</span>
                <span>Level</span>
              </div>
              <div className="fs-risk-rank__list">
                {visibleRows.map((row, index) => {
                  const level = levelMeta(row.riskLevel);
                  const color = level?.color || 'var(--fs-muted)';
                  return (
                    <div className="fs-risk-rank__row" key={`${row.province}-${index}`}>
                      <em>{String(index + 1).padStart(2, '0')}</em>
                      {row.provinceCode ? (
                        <Link to={`/wilayah?province=${row.provinceCode}`} className="fs-risk-rank__name">
                          {row.province}
                        </Link>
                      ) : (
                        <span className="fs-risk-rank__name">{row.province}</span>
                      )}
                      <div className="fs-risk-rank__bar">
                        <i style={{ width: `${row.score}%`, background: color }} />
                      </div>
                      <b style={{ color }}>{row.score}</b>
                      <small style={{ color, borderColor: color }}>
                        {level?.label || row.riskLevel || '—'}
                      </small>
                    </div>
                  );
                })}
              </div>
              {rows.length > 10 && (
                <button
                  type="button"
                  className="fs-risk-rank__more"
                  onClick={() => setShowAll(value => !value)}
                >
                  {showAll ? 'Tampilkan 10 teratas' : `Tampilkan semua (${rows.length} provinsi)`}
                </button>
              )}
            </section>
          </>
        )}

        <section className="fs-risk-flow">
          <div className="fs-risk-flow__head">
            <span className="fs-eyebrow">DI BALIK SKOR</span>
            <h2>Bagaimana angka ini dibuat.</h2>
          </div>
          <div className="fs-risk-flow__grid">
            {FLOW.map((step, index) => {
              const Icon = step.icon;
              return (
                <div key={step.title}>
                  <span className="fs-icon-box"><Icon size={18} /></span>
                  <em>0{index + 1}</em>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
              );
            })}
          </div>

          <div className="fs-risk-model">
            <div>
              <span className="fs-eyebrow">MODEL</span>
              {meta ? (
                <>
                  <h3>{meta.version} · dilatih {formatDate(meta.trainedAt) || '—'}</h3>
                  <div className="fs-risk-model__metrics">
                    {meta.metrics.length > 0 ? meta.metrics.map(metric => (
                      <span key={metric.key}>
                        <em>{metric.label}</em>
                        <b>{Number.isInteger(metric.value) ? metric.value : metric.value.toFixed(2)}</b>
                      </span>
                    )) : <span className="fs-soon">Metrik belum dilaporkan</span>}
                  </div>
                  {meta.features.length > 0 && (
                    <p className="fs-risk-model__features">
                      Fitur: {meta.features.join(' · ')}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <h3>Model ML belum aktif.</h3>
                  <p>
                    Skor saat ini berasal dari aturan ambang, bukan keluaran model. Saat pipeline
                    selesai, versi dan metrik model akan muncul di sini, dan skor per provinsi
                    mengikuti keluarannya.
                  </p>
                  <span className="fs-soon">Menunggu pipeline</span>
                </>
              )}
            </div>
          </div>
        </section>

        <div className="fs-prediction-disclaimer">
          <ShieldAlert size={18} />
          <p>
            Skor risiko adalah alat bantu kewaspadaan, bukan kepastian terjadinya kebakaran dan
            bukan peringatan resmi. Ikuti selalu arahan BMKG, PVMBG, dan BPBD setempat.
          </p>
        </div>
      </div>
    </div>
  );
}
