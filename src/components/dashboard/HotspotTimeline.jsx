import React, { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { CHART_THEME, HOTSPOT_INTENSITY_COLORS } from './chartTheme';

const COLORS = HOTSPOT_INTENSITY_COLORS;

const INTENSITIES = [
  { id: 'all', label: 'Semua intensitas' },
  { id: 'Rendah', label: 'Rendah' },
  { id: 'Sedang', label: 'Sedang' },
  { id: 'Tinggi', label: 'Tinggi' }
];

function formatDateLabel(iso) {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short'
  }).format(date);
}

export default function HotspotTimeline({ rows = [] }) {
  const [intensity, setIntensity] = useState('all');
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const activeIntensities =
      intensity === 'all' ? ['Rendah', 'Sedang', 'Tinggi'] : [intensity];

    const datasets = activeIntensities.map((key) => ({
      label: key,
      data: rows.map((row) => row[key] ?? 0),
      borderColor: COLORS[key],
      backgroundColor: COLORS[key],
      borderWidth: 2,
      tension: 0.35,
      pointRadius: 3,
      pointBackgroundColor: COLORS[key],
      fill: false
    }));

    chartRef.current = new Chart(canvasRef.current, {
      type: 'line',
      data: {
        labels: rows.map((row) => formatDateLabel(row.date)),
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            labels: { color: CHART_THEME.legend, usePointStyle: true, boxWidth: 10 }
          },
          tooltip: {
            backgroundColor: CHART_THEME.tooltipBg,
            borderColor: CHART_THEME.tooltipBorder,
            borderWidth: 1
          }
        },
        scales: {
          x: {
            ticks: { color: CHART_THEME.axis },
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: { color: CHART_THEME.axis, precision: 0 },
            grid: { color: CHART_THEME.grid },
            title: { display: true, text: 'Jumlah titik panas', color: CHART_THEME.muted }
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
  }, [rows, intensity]);

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data timeline titik panas.</p>;
  }

  return (
    <div className="fs-gold-scatter">
      <div className="fs-gold-scatter__head">
        <label>
          Intensitas
          <select
            value={intensity}
            onChange={(event) => setIntensity(event.target.value)}
          >
            {INTENSITIES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="fs-gold-chart">
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
