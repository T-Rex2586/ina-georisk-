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

export default function WeatherTrendChart({ rows = [] }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const byDate = new Map();
    rows.forEach((row) => {
      if (!row.date) return;
      if (!byDate.has(row.date)) {
        byDate.set(row.date, {
          date: row.date,
          temperatureSum: 0,
          temperatureCount: 0,
          precipitationSum: 0,
          precipitationCount: 0
        });
      }
      const entry = byDate.get(row.date);
      const temperature = toNumber(row.temperature);
      if (temperature !== null) {
        entry.temperatureSum += temperature;
        entry.temperatureCount += 1;
      }
      const precipitation = toNumber(row.precipitation);
      if (precipitation !== null) {
        entry.precipitationSum += precipitation;
        entry.precipitationCount += 1;
      }
    });

    const dailyRows = [...byDate.values()].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    const labels = dailyRows.map((row) => formatDateLabel(row.date));
    const temperatures = dailyRows.map((row) =>
      row.temperatureCount ? row.temperatureSum / row.temperatureCount : null
    );
    const precipitation = dailyRows.map((row) =>
      row.precipitationCount
        ? row.precipitationSum / row.precipitationCount
        : null
    );

    chartRef.current = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: 'Curah hujan rata-rata (mm)',
            data: precipitation,
            backgroundColor: alpha(CHART_THEME.teal, 0.42),
            hoverBackgroundColor: alpha(CHART_THEME.teal, 0.65),
            borderRadius: 4,
            barPercentage: 0.55,
            yAxisID: 'y1'
          },
          {
            type: 'line',
            label: 'Suhu rata-rata (°C)',
            data: temperatures,
            borderColor: CHART_THEME.sage,
            backgroundColor: alpha(CHART_THEME.sage, 0.14),
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 3,
            pointBackgroundColor: CHART_THEME.sage,
            spanGaps: true,
            fill: true,
            yAxisID: 'y'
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
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid },
            title: { display: true, text: 'Suhu (°C)', color: CHART_THEME.muted }
          },
          y1: {
            position: 'right',
            ticks: { color: CHART_THEME.axis },
            grid: { drawOnChartArea: false },
            title: {
              display: true,
              text: 'Curah hujan rata-rata (mm)',
              color: CHART_THEME.muted
            }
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
    return <p className="fs-gold-empty">Belum ada data cuaca.</p>;
  }

  return (
    <div className="fs-gold-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}
