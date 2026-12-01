import React, { useMemo, useState } from 'react';

const METRICS = [
  { key: 'composite', label: 'Composite risk', field: 'compositeRiskScore', digits: 0, max: 100 },
  { key: 'fire', label: 'Fire risk', field: 'fireRiskScore', digits: 0, max: 100 },
  { key: 'air', label: 'Air risk', field: 'airQualityRiskScore', digits: 0, max: 100 },
  { key: 'pm25', label: 'PM2.5 max', field: 'pm25Max', digits: 1 },
  { key: 'aqi', label: 'AQI max', field: 'usAqiMax', digits: 0 },
  { key: 'hotspot', label: 'Hotspot 50 km', field: 'hotspotCount50km', digits: 0 },
  { key: 'frp', label: 'FRP 50 km', field: 'frpSum50km', digits: 1 }
];

function formatDateLabel(iso) {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short' }).format(date);
}

function formatValue(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: digits
  }).format(Number(value));
}

function colorForValue(value, maxValue) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 'rgba(233, 237, 227, 0.05)';
  const normalized = Math.max(0, Math.min(1, numeric / Math.max(1, maxValue)));
  const hue = 120 - normalized * 120;
  return `hsla(${hue}, 65%, 45%, 0.82)`;
}

export default function ProvinceRiskHeatmap({ rows = [] }) {
  const [metricKey, setMetricKey] = useState('composite');
  const [sortDir, setSortDir] = useState('desc');
  const metric = METRICS.find((item) => item.key === metricKey) || METRICS[0];

  const { dates, provinces, lookup, maxValue } = useMemo(() => {
    const dates = [...new Set(rows.map((row) => row.date))].sort();
    const stats = new Map();

    const fixedMax = metric.max;

    rows.forEach((row) => {
      if (!stats.has(row.province)) {
        stats.set(row.province, {
          province: row.province,
          total: 0,
          count: 0
        });
      }
      const entry = stats.get(row.province);
      const value = Number(row[metric.field]);
      if (Number.isFinite(value)) {
        entry.total += value;
        entry.count += 1;
      }
    });

    const provinces = [...stats.values()]
      .map((entry) => ({
        province: entry.province,
        average: entry.count ? entry.total / entry.count : 0
      }))
      .sort((a, b) =>
        sortDir === 'desc' ? b.average - a.average : a.average - b.average
      );

    const lookup = new Map(
      rows.map((row) => [`${row.province}|${row.date}`, row])
    );

    let maxValue = fixedMax;
    if (!maxValue) {
      const values = rows
        .map((row) => Number(row[metric.field]))
        .filter((value) => Number.isFinite(value));
      maxValue = Math.max(1, ...values);
    }

    return { dates, provinces, lookup, maxValue };
  }, [rows, metric, sortDir]);

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data heatmap risiko.</p>;
  }

  return (
    <div className="fs-gold-heatmap">
      <div className="fs-gold-heatmap__controls">
        <label>
          Metrik
          <select value={metricKey} onChange={(event) => setMetricKey(event.target.value)}>
            {METRICS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <span className="fs-gold-heatmap__scale">
          Skala 0 – {formatValue(maxValue, metric.digits)}
        </span>
        <button
          type="button"
          className="fs-gold-button"
          onClick={() => setSortDir((previous) => (previous === 'desc' ? 'asc' : 'desc'))}
        >
          {sortDir === 'desc' ? 'Tertinggi → terendah' : 'Terendah → tertinggi'}
        </button>
      </div>

      <div className="fs-gold-heatmap__scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Provinsi</th>
              {dates.map((date) => (
                <th key={date} scope="col">{formatDateLabel(date)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {provinces.map((entry) => (
              <tr key={entry.province}>
                <th scope="row">{entry.province}</th>
                {dates.map((date) => {
                  const cell = lookup.get(`${entry.province}|${date}`);
                  const value = cell ? cell[metric.field] : null;
                  const riskLevel = cell?.riskLevel;
                  return (
                    <td key={date}>
                      <span
                        className="fs-gold-heatmap__cell"
                        style={{ background: colorForValue(value, maxValue) }}
                        title={
                          cell
                            ? `${entry.province} · ${date} · ${metric.label}: ${formatValue(value, metric.digits)}${
                                riskLevel ? ` · ${riskLevel}` : ''
                              }`
                            : 'Tidak ada data'
                        }
                      >
                        {cell ? formatValue(value, metric.digits) : '—'}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="fs-gold-heatmap__legend">
        <span>Rendah</span>
        <i className="is-low" />
        <i className="is-mid" />
        <i className="is-high" />
        <span>Tinggi</span>
      </div>
    </div>
  );
}
