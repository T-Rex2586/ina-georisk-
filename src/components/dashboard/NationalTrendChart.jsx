import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';

function formatDateLabel(iso) {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short' }).format(date);
}

export default function NationalTrendChart({ rows = [] }) {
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
            type: 'line',
            label: 'Rata-rata PM2.5',
            data: rows.map((row) => row.nationalAvgPm25),
            borderColor: '#ff873d',
            backgroundColor: 'rgba(255, 135, 61, 0.18)',
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 3,
            yAxisID: 'y'
          },
          {
            type: 'line',
            label: 'AQI maksimum',
            data: rows.map((row) => row.nationalMaxAqi),
            borderColor: '#e5484d',
            backgroundColor: 'rgba(229, 72, 77, 0.14)',
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 3,
            yAxisID: 'y1'
          },
          {
            type: 'bar',
            label: 'Total hotspot',
            data: rows.map((row) => row.totalHotspots),
            backgroundColor: 'rgba(227, 179, 65, 0.45)',
            borderRadius: 4,
            barPercentage: 0.55,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            labels: { color: '#e9ede3', boxWidth: 12, usePointStyle: true }
          },
          tooltip: {
            backgroundColor: 'rgba(7, 19, 14, 0.95)',
            borderColor: 'rgba(233, 237, 227, 0.18)',
            borderWidth: 1
          }
        },
        scales: {
          x: {
            ticks: { color: '#a6b5aa' },
            grid: { display: false }
          },
          y: {
            position: 'left',
            ticks: { color: '#a6b5aa' },
            grid: { color: 'rgba(233, 237, 227, 0.06)' },
            title: { display: true, text: 'PM2.5', color: '#a6b5aa' }
          },
          y1: {
            position: 'right',
            ticks: { color: '#a6b5aa' },
            grid: { drawOnChartArea: false },
            title: { display: true, text: 'AQI / Hotspot', color: '#a6b5aa' }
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
    return <p className="fs-gold-empty">Belum ada data tren nasional.</p>;
  }

  return (
    <div className="fs-gold-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}
