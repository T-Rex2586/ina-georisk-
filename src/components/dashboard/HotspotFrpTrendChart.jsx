import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { CHART_THEME, alpha } from './chartTheme';

function formatDateLabel(iso) {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short'
  }).format(date);
}

function buildDailySeries(rows) {
  const byDate = new Map();
  rows.forEach((row) => {
    const key = row.date || row.runDate;
    if (!key) return;
    const current = byDate.get(key) || {
      date: key,
      frpSum: 0,
      highCount: 0
    };
    current.frpSum += Number(row.frp) || 0;
    if (row.fireIntensityClass === 'Tinggi') current.highCount += 1;
    byDate.set(key, current);
  });
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export default function HotspotFrpTrendChart({ rows = [] }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const dailyRows = buildDailySeries(rows);

    chartRef.current = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels: dailyRows.map((row) => formatDateLabel(row.date)),
        datasets: [
          {
            type: 'bar',
            label: 'Total FRP (MW)',
            data: dailyRows.map((row) => row.frpSum),
            backgroundColor: alpha(CHART_THEME.amber, 0.42),
            hoverBackgroundColor: alpha(CHART_THEME.amber, 0.65),
            borderRadius: 4,
            barPercentage: 0.55,
            yAxisID: 'y'
          },
          {
            type: 'line',
            label: 'Titik panas intensitas tinggi',
            data: dailyRows.map((row) => row.highCount),
            borderColor: CHART_THEME.coral,
            backgroundColor: alpha(CHART_THEME.coral, 0.14),
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 3,
            pointBackgroundColor: CHART_THEME.coral,
            fill: true,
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
            labels: { color: CHART_THEME.legend, boxWidth: 12, usePointStyle: true }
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
            position: 'left',
            beginAtZero: true,
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid },
            title: { display: true, text: 'FRP (MW)', color: CHART_THEME.muted }
          },
          y1: {
            position: 'right',
            beginAtZero: true,
            ticks: { color: CHART_THEME.axis, precision: 0 },
            grid: { drawOnChartArea: false },
            title: { display: true, text: 'Intensitas tinggi', color: CHART_THEME.muted }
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
    return <p className="fs-gold-empty">Belum ada data FRP titik panas.</p>;
  }

  return (
    <div className="fs-gold-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}
