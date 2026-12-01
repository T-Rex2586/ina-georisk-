import React, { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';

const METRICS = [
  { key: 'temperature', label: 'Suhu (°C)' },
  { key: 'humidity', label: 'Kelembapan (%)' },
  { key: 'windSpeed', label: 'Angin (m/s)' },
  { key: 'precipitation', label: 'Presipitasi (mm)' }
];

const COLORS = {
  Baik: '#6fbf73',
  Sedang: '#e3b341',
  'Tidak Sehat (Sensitif)': '#f08c3a',
  'Tidak Sehat': '#e5484d'
};

export default function WeatherScatter({ rows = [] }) {
  const [metric, setMetric] = useState('temperature');
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const points = rows.map((row) => ({
      x: Number(row[metric]) || 0,
      y: Number(row.pm25) || 0,
      meta: row
    }));
    const metricLabel = METRICS.find((item) => item.key === metric)?.label || metric;

    chartRef.current = new Chart(canvasRef.current, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: 'Kota/hari',
            data: points,
            pointRadius: 5,
            pointHoverRadius: 7,
            pointBackgroundColor: points.map(
              (point) => COLORS[point.meta.aqiCategory] || '#8fb8d8'
            )
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(7, 19, 14, 0.95)',
            borderColor: 'rgba(233, 237, 227, 0.18)',
            borderWidth: 1,
            callbacks: {
              label: (context) => {
                const meta = context.raw.meta;
                const scope = meta.province || meta.location || '—';
                return `${scope} · ${meta.date} · PM2.5 ${meta.pm25} · ${metricLabel}: ${context.raw.x} · ${meta.aqiCategory || '—'}`;
              }
            }
          }
        },
        scales: {
          x: {
            title: { display: true, text: metricLabel, color: '#a6b5aa' },
            ticks: { color: '#a6b5aa' },
            grid: { color: 'rgba(233, 237, 227, 0.06)' }
          },
          y: {
            title: { display: true, text: 'PM2.5 (µg/m³)', color: '#a6b5aa' },
            ticks: { color: '#a6b5aa' },
            grid: { color: 'rgba(233, 237, 227, 0.06)' }
          }
        }
      }
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [rows, metric]);

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data cuaca.</p>;
  }

  return (
    <div className="fs-gold-scatter">
      <div className="fs-gold-scatter__head">
        <label>
          Sumbu X
          <select value={metric} onChange={(event) => setMetric(event.target.value)}>
            {METRICS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="fs-gold-scatter__legend">
          {Object.entries(COLORS).map(([label, color]) => (
            <span key={label}>
              <i style={{ background: color }} />
              {label}
            </span>
          ))}
        </div>
      </div>
      <div className="fs-gold-chart">
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
