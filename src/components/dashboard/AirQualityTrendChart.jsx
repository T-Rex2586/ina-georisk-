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

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildDailySeries(rows) {
  const byDate = new Map();
  rows.forEach((row) => {
    if (!row.date) return;
    const current = byDate.get(row.date) || {
      date: row.date,
      pm25Sum: 0,
      pm25Count: 0,
      pm10Sum: 0,
      pm10Count: 0
    };
    const pm25 = toNumber(row.pm25);
    if (pm25 !== null) {
      current.pm25Sum += pm25;
      current.pm25Count += 1;
    }
    const pm10 = toNumber(row.pm10);
    if (pm10 !== null) {
      current.pm10Sum += pm10;
      current.pm10Count += 1;
    }
    byDate.set(row.date, current);
  });
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export default function AirQualityTrendChart({ rows = [] }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const dailyRows = buildDailySeries(rows);

    chartRef.current = new Chart(canvasRef.current, {
      type: 'line',
      data: {
        labels: dailyRows.map((row) => formatDateLabel(row.date)),
        datasets: [
          {
            label: 'Rata-rata PM2.5',
            data: dailyRows.map((row) =>
              row.pm25Count ? row.pm25Sum / row.pm25Count : null
            ),
            borderColor: CHART_THEME.sage,
            backgroundColor: alpha(CHART_THEME.sage, 0.14),
            borderWidth: 2.5,
            tension: 0.35,
            pointRadius: 3,
            pointStyle: 'circle',
            pointBackgroundColor: CHART_THEME.sage,
            pointBorderColor: CHART_THEME.sage,
            spanGaps: true,
            fill: true
          },
          {
            label: 'Rata-rata PM10',
            data: dailyRows.map((row) =>
              row.pm10Count ? row.pm10Sum / row.pm10Count : null
            ),
            borderColor: CHART_THEME.blue,
            backgroundColor: alpha(CHART_THEME.blue, 0.1),
            borderWidth: 2,
            borderDash: [7, 5],
            tension: 0.35,
            pointRadius: 3,
            pointStyle: 'rectRot',
            pointBackgroundColor: CHART_THEME.blue,
            pointBorderColor: CHART_THEME.blue,
            spanGaps: true,
            fill: false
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
            beginAtZero: true,
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid },
            title: { display: true, text: 'µg/m³', color: CHART_THEME.muted }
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
    return <p className="fs-gold-empty">Belum ada data tren polutan.</p>;
  }

  return (
    <div className="fs-gold-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}
