import React from 'react';
import { Link } from 'react-router-dom';
import {
  BrainCircuit,
  CircleDashed,
  Database,
  ArrowRight,
  ShieldAlert,
  Flame,
  Wind
} from 'lucide-react';
import { useEnvironment } from '../context/EnvironmentContext';

function riskColor(level) {
  switch (String(level || '').toLowerCase()) {
    case 'ekstrem': return '#ef4444';
    case 'tinggi': return '#f97316';
    case 'sedang': return '#facc15';
    case 'rendah': return '#10b981';
    default: return '#94a3b8';
  }
}

function formatScore(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : '-';
}

export default function PredictionPage() {
  const { provinceRisk, mlFeatures, loading, isAzure } = useEnvironment();
  const rows = Array.isArray(provinceRisk) ? provinceRisk : [];
  const features = Array.isArray(mlFeatures) ? mlFeatures : [];
  const topRows = rows.slice(0, 12);
  const avgComposite = rows.length
    ? rows.reduce((sum, row) => sum + (Number(row.compositeRiskScore) || 0), 0) / rows.length
    : null;

  return (
    <div className="fs-page fs-prediction-page">
      <div className="fs-container">
        <header className="fs-page-head">
          <div>
            <span className="fs-eyebrow">SKOR RISIKO PROVINSI</span>
            <h1>Risiko multi-bahaya dari Azure Gold.</h1>
            <p>
              Skor dihitung dari <code>analytics_province_risk_scorecard</code> (aturan ambang
              hotspot, kekeringan, suhu, kelembapan, dan AQI) — bukan output inference model ML.
            </p>
          </div>
          <span className={`fs-data-tag ${isAzure ? 'is-live' : 'is-demo'}`}>
            {isAzure ? 'Azure Gold' : 'Data Azure belum tersedia'}
          </span>
        </header>

        {loading ? (
          <section className="fs-prediction-empty">
            <div className="fs-prediction-empty__icon"><CircleDashed size={30} /></div>
            <div>
              <h2>Memuat skor risiko dari Azure Gold…</h2>
              <p>Menunggu respons <code>/api/province-risk</code>.</p>
            </div>
          </section>
        ) : rows.length === 0 ? (
          <section className="fs-prediction-empty">
            <div className="fs-prediction-empty__icon"><BrainCircuit size={30} /></div>
            <div>
              <h2>Tidak ada data skor risiko untuk ditampilkan.</h2>
              <p>
                Pastikan tabel Gold <code>analytics_province_risk_scorecard</code> sudah terbentuk
                dari pipeline Synapse.
              </p>
              <Link to="/tentang" className="fs-text-link">
                Baca metodologi dan keterbatasan <ArrowRight size={14} />
              </Link>
            </div>
          </section>
        ) : (
          <>
            <section className="fs-prediction-grid">
              <article>
                <span className="fs-icon-box"><Database size={19} /></span>
                <h3>Provinsi dipantau</h3>
                <p><strong>{rows.length}</strong> provinsi memiliki skor risiko terbaru di Gold.</p>
                <span className="fs-soon">Azure Gold</span>
              </article>
              <article>
                <span className="fs-icon-box"><Flame size={19} /></span>
                <h3>Rata-rata risiko komposit</h3>
                <p><strong>{avgComposite === null ? '-' : formatScore(avgComposite)}</strong> dari skala 0–100.</p>
                <span className="fs-soon">Rule-based scorecard</span>
              </article>
              <article>
                <span className="fs-icon-box"><Wind size={19} /></span>
                <h3>Feature store</h3>
                <p><strong>{features.length}</strong> provinsi punya fitur ML harian di Gold.</p>
                <span className="fs-soon">Bukan prediksi model</span>
              </article>
            </section>

            <section className="fs-status-table">
              <h2>Peringkat risiko provinsi</h2>
              <div className="fs-status-rows">
                {topRows.map(row => (
                  <div key={row.province} style={{ gridTemplateColumns: '1.4fr 0.6fr 0.9fr 0.9fr 0.9fr' }}>
                    <span>{row.province}</span>
                    <b style={{ color: riskColor(row.riskLevel) }}>{formatScore(row.compositeRiskScore)}</b>
                    <small style={{ color: riskColor(row.riskLevel), fontWeight: 700 }}>{row.riskLevel || '-'}</small>
                    <small>Karhutla {formatScore(row.fireRiskScore)}</small>
                    <small>AQI {formatScore(row.airQualityRiskScore)}</small>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        <div className="fs-prediction-disclaimer">
          <ShieldAlert size={18} />
          <p>
            Skor risiko adalah informasi pendukung kewaspadaan — bukan kepastian terjadinya
            kebakaran. Selalu ikuti peringatan resmi BMKG, PVMBG, dan BPBD.
          </p>
        </div>
      </div>
    </div>
  );
}
