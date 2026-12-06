import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { CHART_THEME, alpha } from './chartTheme';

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
            type: 'bar',
            label: 'Total titik panas',
            data: rows.map((row) => row.totalHotspots),
            backgroundColor: alpha(CHART_THEME.amber, 0.42),
            hoverBackgroundColor: alpha(CHART_THEME.amber, 0.65),
            borderRadius: 4,
            barPercentage: 0.55,
            yAxisID: 'y1'
          },
          {
            type: 'line',
            label: 'AQI maksimum',
            data: rows.map((row) => row.nationalMaxAqi),
            borderColor: CHART_THEME.coral,
            backgroundColor: alpha(CHART_THEME.coral, 0.14),
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 3,
            pointBackgroundColor: CHART_THEME.coral,
            pointBorderColor: CHART_THEME.coral,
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
            title: { display: true, text: 'AQI', color: CHART_THEME.muted }
          },
          y1: {
            position: 'right',
            ticks: { color: CHART_THEME.axis },
            grid: { drawOnChartArea: false },
            title: { display: true, text: 'Titik panas', color: CHART_THEME.muted }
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
