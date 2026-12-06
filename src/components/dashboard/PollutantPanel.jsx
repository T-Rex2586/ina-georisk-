import React, { useMemo } from 'react';

const POLLUTANTS = [
  { key: 'pm25', label: 'PM2.5' },
  { key: 'pm10', label: 'PM10' },
  { key: 'co', label: 'CO' },
  { key: 'no2', label: 'NO2' },
  { key: 'so2', label: 'SO2' },
  { key: 'o3', label: 'O3' }
];

function slug(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function average(values) {
  const numbers = values
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
  if (!numbers.length) return null;
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: digits
  }).format(Number(value));
}

export default function PollutantPanel({ rows = [], referenceRows = [] }) {
  const current = useMemo(() => {
    if (!rows.length) return null;
    if (rows.length === 1) return rows[0];

    const averaged = {};
    POLLUTANTS.forEach(({ key }) => {
      averaged[key] = average(rows.map((row) => row[key]));
    });

    return {
      ...averaged,
      province: null,
      aqiCategory: 'Rata-rata',
      usAqi: average(rows.map((row) => row.usAqi))
    };
  }, [rows]);

  const scopeLabel =
    rows.length > 1 ? `Rata-rata ${rows.length} provinsi` : rows[0]?.province || '—';

  const maxByKey = useMemo(() => {
    const reference = referenceRows.length ? referenceRows : rows;
    const max = {};
    POLLUTANTS.forEach(({ key }) => {
      max[key] = Math.max(
        1,
        ...reference.map((row) => Number(row[key]) || 0)
      );
    });
    return max;
  }, [rows, referenceRows]);

  if (!rows.length || !current) {
    return <p className="fs-gold-empty">Belum ada data polutan.</p>;
  }

  return (
    <div className="fs-gold-pollutant">
      <div className="fs-gold-pollutant__head">
        <span className="fs-gold-pollutant__scope">{scopeLabel}</span>
        <span className={`fs-gold-aqi-chip fs-gold-aqi-chip--${slug(current.aqiCategory)}`}>
          {current.aqiCategory || '—'}
        </span>
      </div>

      <div className="fs-gold-bar-list">
        {POLLUTANTS.map(({ key, label }) => {
          const value = Number(current[key]) || 0;
          const percent = Math.max(2, Math.round((value / maxByKey[key]) * 100));
          return (
            <div className="fs-gold-bar-row" key={key}>
              <span>{label}</span>
              <div>
                <i style={{ width: `${percent}%` }} />
              </div>
              <b>{value.toLocaleString('id-ID', { maximumFractionDigits: 1 })}</b>
            </div>
          );
        })}
      </div>

      <p className="fs-gold-note">
        Satuan µg/m³ · AQI {formatNumber(current.usAqi, 1)} · {scopeLabel}
      </p>
    </div>
  );
}
