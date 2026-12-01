import React, { useMemo, useState } from 'react';

const POLLUTANTS = [
  { key: 'pm25', label: 'PM2.5' },
  { key: 'pm10', label: 'PM10' },
  { key: 'co', label: 'CO' },
  { key: 'no2', label: 'NO2' },
  { key: 'so2', label: 'SO2' },
  { key: 'o3', label: 'O3' }
];

function formatValue(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 1
  }).format(Number(value));
}

function colorForValue(value, maxValue) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 'rgba(233, 237, 227, 0.05)';
  const normalized = Math.max(0, Math.min(1, numeric / Math.max(1, maxValue)));
  const hue = 120 - normalized * 120;
  return `hsla(${hue}, 65%, 45%, 0.82)`;
}

function SortHeader({ label, sortKey, sort, onSort }) {
  const active = sort.key === sortKey;
  const arrow = active ? (sort.dir === 'desc' ? ' ↓' : ' ↑') : '';

  return (
    <th
      className={`is-sortable ${active ? 'is-sorted' : ''}`}
      onClick={() => onSort(sortKey)}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      title="Klik untuk mengurutkan"
    >
      {label}
      {arrow}
    </th>
  );
}

export default function PollutantHeatmap({ rows = [], referenceRows = [] }) {
  const [sort, setSort] = useState({ key: 'pm25', dir: 'desc' });

  const { provinces, maxByKey } = useMemo(() => {
    const reference = referenceRows.length ? referenceRows : rows;
    const maxByKey = {};
    POLLUTANTS.forEach(({ key }) => {
      const values = reference
        .map((row) => Number(row[key]))
        .filter((value) => Number.isFinite(value));
      maxByKey[key] = Math.max(1, ...values);
    });

    const sortValue = (row) =>
      sort.key === 'province' ? row.province || '' : Number(row[sort.key]) || 0;

    const provinces = [...rows].sort((a, b) => {
      const av = sortValue(a);
      const bv = sortValue(b);
      const result =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sort.dir === 'asc' ? result : -result;
    });

    return { provinces, maxByKey };
  }, [rows, referenceRows, sort]);

  const handleSort = (key) => {
    setSort((previous) => {
      if (previous.key === key) {
        return { key, dir: previous.dir === 'desc' ? 'asc' : 'desc' };
      }
      return { key, dir: 'desc' };
    });
  };

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data polutan.</p>;
  }

  return (
    <div className="fs-gold-heatmap">
      <p className="fs-gold-note">Klik judul kolom untuk mengurutkan provinsi.</p>
      <div className="fs-gold-heatmap__scroll">
        <table>
          <thead>
            <tr>
              <SortHeader label="Provinsi" sortKey="province" sort={sort} onSort={handleSort} />
              {POLLUTANTS.map((pollutant) => (
                <SortHeader
                  key={pollutant.key}
                  label={pollutant.label}
                  sortKey={pollutant.key}
                  sort={sort}
                  onSort={handleSort}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {provinces.map((row) => (
              <tr key={row.province}>
                <th scope="row">{row.province}</th>
                {POLLUTANTS.map((pollutant) => (
                  <td key={pollutant.key}>
                    <span
                      className="fs-gold-heatmap__cell"
                      style={{
                        background: colorForValue(
                          row[pollutant.key],
                          maxByKey[pollutant.key]
                        )
                      }}
                      title={`${row.province} · ${pollutant.label}: ${formatValue(
                        row[pollutant.key]
                      )} µg/m³`}
                    >
                      {formatValue(row[pollutant.key])}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fs-gold-note">
        Warna relatif per polutan (skala masing-masing) · satuan µg/m³.
      </p>
    </div>
  );
}
