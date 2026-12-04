import React, { useEffect, useState } from 'react';
import { BrainCircuit } from 'lucide-react';
import { fetchRisk, mlopsEnabled, RISK_LEVELS } from '../services/riskService';
import { featureLabel, horizonLabel } from '../config/mlFeatureLabels';

function formatDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

/**
 * Kartu skor risiko dari model MLOps.
 *
 * - Halaman publik: `showEmptyState` false → tidak merender apa pun kalau
 *   endpoint belum ada, supaya pengunjung tidak melihat fitur setengah jadi.
 * - Dashboard: `showEmptyState` true → tampilkan status "belum aktif".
 */
export default function RiskScoreCard({
  provinceCode,
  provinceName,
  showEmptyState = false,
  className = ''
}) {
  const [state, setState] = useState({ status: mlopsEnabled ? 'idle' : 'off', risk: null });

  useEffect(() => {
    if (!mlopsEnabled) {
      setState({ status: 'off', risk: null });
      return undefined;
    }
    if (!provinceCode) {
      setState({ status: 'idle', risk: null });
      return undefined;
    }

    let active = true;
    setState({ status: 'loading', risk: null });

    fetchRisk({ province: provinceCode }).then(risk => {
      if (!active) return;
      setState({ status: risk ? 'ready' : 'empty', risk });
    });

    return () => {
      active = false;
    };
  }, [provinceCode]);

  if (state.status === 'off') return null;
  if (!mlopsEnabled) return null;

  if (!state.risk) {
    if (!showEmptyState) return null;

    return (
      <section className={`fs-risk-card is-empty ${className}`.trim()}>
        <div className="fs-risk-card__head">
          <span className="fs-eyebrow"><BrainCircuit size={11} /> SKOR RISIKO MODEL</span>
        </div>
        <div className="fs-risk-card__placeholder">
          {state.status === 'loading'
            ? 'Memuat skor risiko…'
            : 'Belum aktif — menunggu endpoint /api/risk dari pipeline MLOps.'}
        </div>
      </section>
    );
  }

  const risk = state.risk;
  const level = risk.level ? RISK_LEVELS[risk.level] : null;
  const color = level?.color || 'var(--fs-ember)';
  const trained = risk.model?.trainedAt ? formatDate(risk.model.trainedAt) : null;

  return (
    <section className={`fs-risk-card ${className}`.trim()}>
      <div className="fs-risk-card__head">
        <span className="fs-eyebrow"><BrainCircuit size={11} /> SKOR RISIKO MODEL</span>
        {level && (
          <span className="fs-risk-card__level" style={{ color, borderColor: color }}>
            {level.label}
          </span>
        )}
      </div>

      <div className="fs-risk-card__score">
        <strong style={{ color }}>{Math.round(risk.score)}</strong>
        <span>/100</span>
        <em>
          {provinceName || 'Wilayah'}
          {risk.horizonDays ? ` · ${horizonLabel('D0-D2', risk.horizonDays)}` : ''}
        </em>
      </div>

      <div className="fs-risk-card__meter">
        <i style={{ width: `${risk.score}%`, background: color }} />
      </div>

      {risk.confidence !== null && (
        <div className="fs-risk-card__meta">
          <span>Keyakinan model</span>
          <b>{Math.round(risk.confidence * 100)}%</b>
        </div>
      )}

      {risk.drivers.length > 0 && (
        <>
          <p className="fs-risk-card__drivers-note">
            Persentase adalah besarnya pengaruh fitur terhadap skor model.
          </p>
          <ul className="fs-risk-card__drivers">
            {risk.drivers.map(driver => (
              <li key={driver.label}>
                <span>{featureLabel(driver.label)}</span>
                <div><i style={{ width: `${(driver.weight ?? 0) * 100}%` }} /></div>
                {driver.weight !== null && <b>{Math.round(driver.weight * 100)}%</b>}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="fs-risk-card__footer">
        <span>
          {risk.model
            ? `${risk.model.name || 'Model'} v${risk.model.version}${trained ? ` · dilatih ${trained}` : ''}`
            : 'Versi model tidak disebutkan'}
        </span>
        <em>Skor model, bukan peringatan resmi BMKG/BPBD.</em>
      </div>
    </section>
  );
}
