import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { CHART_THEME, HOTSPOT_INTENSITY_COLORS } from './chartTheme';

const COLORS = HOTSPOT_INTENSITY_COLORS;

export default function HotspotScatter({ rows = [] }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const points = rows.map((row) => ({
      x: Number(row.frp) || 0,
      y: Number(row.brightness) || 0,
      meta: row
    }));

    chartRef.current = new Chart(canvasRef.current, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: 'Titik panas',
            data: points,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBackgroundColor: points.map(
              (point) =>
                COLORS[point.meta.fireIntensityClass] || CHART_THEME.blue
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
                const row = context.raw.meta;
                return `${row.satellite || '—'} · FRP ${row.frp ?? '—'} MW · Brightness ${row.brightness ?? '—'} K · ${row.fireIntensityClass || '—'}`;
              },
              afterLabel: (context) => {
                const row = context.raw.meta;
                return `${row.latitude?.toFixed?.(3) ?? '—'}, ${row.longitude?.toFixed?.(3) ?? '—'} · ${row.date || '—'}`;
              }
            }
          }
        },
        scales: {
          x: {
            title: { display: true, text: 'FRP (MW)', color: CHART_THEME.muted },
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid }
          },
          y: {
            title: { display: true, text: 'Brightness (K)', color: CHART_THEME.muted },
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
  }, [rows]);

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada titik panas pada rentang ini.</p>;
  }

  return (
    <div className="fs-gold-chart fs-gold-chart--hotspot">
      <canvas ref={canvasRef} />
    </div>
  );
}
