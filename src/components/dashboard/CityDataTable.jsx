import React from 'react';
import { Download } from 'lucide-react';

function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: digits
  }).format(Number(value));
}

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function riskClass(level) {
  return `fs-gold-risk fs-gold-risk--${String(level || '').toLowerCase()}`;
}

function formatDateLabel(iso) {
  if (!iso) return 'tanggal terpilih';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

export default function CityDataTable({ rows = [], date }) {
  const exportCsv = () => {
    const headers = [
      'Kota',
      'Provinsi',
      'Tanggal',
      'Risk Level',
      'Composite',
      'Fire Risk',
      'Air Risk',
      'PM2.5 Max',
      'AQI Max',
      'Kategori AQI',
      'Hotspot 50km',
      'FRP 50km'
    ];

    const lines = [headers.join(',')];
    rows.forEach((row) => {
      lines.push(
        [
          row.location,
          row.province,
          row.date,
          row.riskLevel,
          row.compositeRiskScore,
          row.fireRiskScore,
          row.airQualityRiskScore,
          row.pm25Max,
          row.usAqiMax,
          row.aqiCategory,
          row.hotspotCount50km,
          row.frpSum50km
        ]
          .map(csvEscape)
          .join(',')
      );
    });

    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `georisk-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data kota.</p>;
  }

  return (
    <div className="fs-gold-table-wrap">
      <div className="fs-gold-table-head">
        <h3>Ringkasan kota · {formatDateLabel(date)}</h3>
        <button type="button" className="fs-gold-button" onClick={exportCsv}>
          <Download size={14} /> Unduh CSV
        </button>
      </div>

      <div className="fs-gold-table-scroll">
        <table className="fs-gold-table">
          <thead>
            <tr>
              <th>Kota</th>
              <th>Provinsi</th>
              <th>Risiko</th>
              <th>Composite</th>
              <th>Fire</th>
              <th>Air</th>
              <th>PM2.5 max</th>
              <th>AQI max</th>
              <th>Kategori AQI</th>
              <th>Hotspot 50km</th>
              <th>FRP 50km</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.location}>
                <td>{row.location}</td>
                <td>{row.province}</td>
                <td>
                  <span className={riskClass(row.riskLevel)}>{row.riskLevel || '—'}</span>
                </td>
                <td>{formatNumber(row.compositeRiskScore)}</td>
                <td>{formatNumber(row.fireRiskScore)}</td>
                <td>{formatNumber(row.airQualityRiskScore)}</td>
                <td>{formatNumber(row.pm25Max)}</td>
                <td>{formatNumber(row.usAqiMax, 0)}</td>
                <td>{row.aqiCategory || '—'}</td>
                <td>{formatNumber(row.hotspotCount50km, 0)}</td>
                <td>{formatNumber(row.frpSum50km)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
