import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import { predictManual } from '../services/riskService';
import { featureLabel } from '../config/mlFeatureLabels';
import {
  featureGroupKeys,
  featureStep,
  featureUnit
} from '../config/mlFeatureFields';

function initialValues(features) {
  return Object.fromEntries(features.map((feature) => [feature, 0]));
}

function formatProbability(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '-';
  return `${(number * 100).toFixed(1)}%`;
}

function PredictGroup({ group, values, onChange, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <details
      className="fs-risk-predict__group"
      open={open}
      onToggle={(event) => setOpen(event.target.open)}
    >
      <summary>
        {group.label}
        <span>{group.keys.length} fitur</span>
      </summary>
      <div className="fs-risk-predict__grid">
        {group.keys.map((key) => (
          <label key={key} className="fs-risk-predict__field">
            <span>{featureLabel(key)}</span>
            <div>
              <input
                type="number"
                step={featureStep(key)}
                value={values[key] ?? 0}
                onChange={onChange(key)}
              />
              {featureUnit(key) && <em>{featureUnit(key)}</em>}
            </div>
          </label>
        ))}
      </div>
    </details>
  );
}

export default function MlPredictPanel({ features = [], modelVersion }) {
  const [values, setValues] = useState(() => initialValues(features));
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setValues(initialValues(features));
    setResult(null);
    setError(null);
  }, [features]);

  const groups = useMemo(() => featureGroupKeys(features), [features]);

  const handleChange = (key) => (event) => {
    const raw = event.target.value;
    setValues((previous) => ({
      ...previous,
      [key]: raw === '' ? 0 : Number(raw)
    }));
  };

  const handleReset = () => {
    setValues(initialValues(features));
    setResult(null);
    setError(null);
  };

  const handleSubmit = async () => {
    setError(null);
    setResult(null);

    const row = {};
    features.forEach((key) => {
      const number = Number(values[key]);
      row[key] = Number.isFinite(number) ? number : 0;
    });

    setLoading(true);
    try {
      const response = await predictManual({ data: [row] });
      setResult(response);
    } catch (requestError) {
      setError(requestError.message || 'Prediksi gagal.');
    } finally {
      setLoading(false);
    }
  };

  if (!features.length) {
    return (
      <p className="fs-risk-trend__empty">
        Metadata fitur model belum tersedia. Panel POST menunggu{' '}
        <code>/api/ml/model/meta</code>.
      </p>
    );
  }

  const predictions = Array.isArray(result?.predictions) ? result.predictions : [];

  return (
    <div className="fs-risk-predict">
      <p className="fs-risk-predict__hint">
        Isi nilai fitur sesuai data aktual. Nilai awal 0; fitur yang tidak
        diketahui boleh dibiarkan 0. Model: {modelVersion || '-'}.
      </p>

      <div className="fs-risk-predict__groups">
        {groups.map((group, index) => (
          <PredictGroup
            key={group.id}
            group={group}
            values={values}
            onChange={handleChange}
            defaultOpen={index === 0}
          />
        ))}
      </div>

      {error && <p className="fs-risk-predict__error">{error}</p>}

      {predictions.length > 0 && (
        <div className="fs-risk-predict__result">
          <div className="fs-risk-predict__result-head">
            <strong>Hasil prediksi</strong>
            <span>
              {result.threshold !== undefined && result.threshold !== null
                ? `Threshold ${formatProbability(result.threshold)} · `
                : ''}
              {result.count ?? predictions.length} baris
            </span>
          </div>
          {predictions.map((prediction, index) => (
            <div className="fs-risk-predict__row" key={index}>
              <span>#{index + 1}</span>
              <b>{formatProbability(prediction.risk_probability)}</b>
              <em className={prediction.risk_flag ? 'is-alert' : 'is-safe'}>
                {prediction.risk_flag ? 'Berisiko' : 'Tidak berisiko'}
              </em>
            </div>
          ))}
        </div>
      )}

      <div className="fs-risk-predict__actions">
        <button type="button" className="fs-risk-rank__more" onClick={handleReset}>
          <RefreshCw size={13} /> Reset
        </button>
        <button
          type="button"
          className="fs-risk-rank__more fs-risk-predict__primary"
          onClick={handleSubmit}
          disabled={loading}
        >
          <Send size={13} /> {loading ? 'Menghitung...' : 'Prediksi'}
        </button>
      </div>
    </div>
  );
}
