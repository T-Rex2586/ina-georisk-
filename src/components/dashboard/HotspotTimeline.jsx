import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';

const COLORS = {
  Rendah: '#facc15',
  Sedang: '#fb923c',
  Tinggi: '#dc2626'
};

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
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    chartRef.current = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels: rows.map((row) => formatDateLabel(row.date)),
        datasets: [
          {
            label: 'Rendah',
            data: rows.map((row) => row.Rendah),
            backgroundColor: COLORS.Rendah,
            borderRadius: 3
          },
          {
            label: 'Sedang',
            data: rows.map((row) => row.Sedang),
            backgroundColor: COLORS.Sedang,
            borderRadius: 3
          },
          {
            label: 'Tinggi',
            data: rows.map((row) => row.Tinggi),
            backgroundColor: COLORS.Tinggi,
            borderRadius: 3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: { color: '#e9ede3', usePointStyle: true, boxWidth: 10 }
          }
        },
        scales: {
          x: {
            stacked: true,
            ticks: { color: '#a6b5aa' },
            grid: { display: false }
          },
          y: {
            stacked: true,
            ticks: { color: '#a6b5aa' },
            grid: { color: 'rgba(233, 237, 227, 0.06)' },
            title: { display: true, text: 'Jumlah titik panas', color: '#a6b5aa' }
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
    return <p className="fs-gold-empty">Belum ada data timeline titik panas.</p>;
  }

  return (
    <div className="fs-gold-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}
