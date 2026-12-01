import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';

const COLORS = {
  Rendah: '#facc15',
  Sedang: '#fb923c',
  Tinggi: '#dc2626'
};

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
              (point) => COLORS[point.meta.fireIntensityClass] || '#8fb8d8'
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
            title: { display: true, text: 'FRP (MW)', color: '#a6b5aa' },
            ticks: { color: '#a6b5aa' },
            grid: { color: 'rgba(233, 237, 227, 0.06)' }
          },
          y: {
            title: { display: true, text: 'Brightness (K)', color: '#a6b5aa' },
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
