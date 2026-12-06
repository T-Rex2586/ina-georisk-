import React, { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { AQI_CATEGORY_COLORS, CHART_THEME } from './chartTheme';

const METRICS = [
  { key: 'temperature', label: 'Suhu (°C)' },
  { key: 'humidity', label: 'Kelembapan (%)' },
  { key: 'windSpeed', label: 'Angin (m/s)' },
  { key: 'precipitation', label: 'Presipitasi (mm)' }
];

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
              (point) =>
                AQI_CATEGORY_COLORS[point.meta.aqiCategory] || CHART_THEME.blue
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
            backgroundColor: CHART_THEME.tooltipBg,
            borderColor: CHART_THEME.tooltipBorder,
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
            title: { display: true, text: metricLabel, color: CHART_THEME.muted },
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid }
          },
          y: {
            title: { display: true, text: 'PM2.5 (µg/m³)', color: CHART_THEME.muted },
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid }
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
          {Object.entries(AQI_CATEGORY_COLORS).map(([label, color]) => (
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
