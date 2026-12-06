import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { CHART_THEME, alpha } from './dashboard/chartTheme';

function formatDateLabel(iso) {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short'
  }).format(date);
}

export default function RiskTrendChart({ history, province, loading }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const points = history?.points || [];
  const hasProvince = Boolean(province);
  const hasActual = points.some((point) => point.actualNextDay !== null);
  const probabilityValues = points
    .map((point) => Number(point.probability))
    .filter((value) => Number.isFinite(value));
  const maxProbability = probabilityValues.length
    ? Math.max(...probabilityValues) * 100
    : 0;
  const yMax = Math.max(5, Math.ceil(maxProbability * 1.25));

  useEffect(() => {
    if (!canvasRef.current || !hasProvince || !points.length) return undefined;
    if (chartRef.current) chartRef.current.destroy();

    chartRef.current = new Chart(canvasRef.current, {
      type: 'line',
      data: {
        labels: points.map((point) => formatDateLabel(point.date)),
        datasets: [
          {
            label: 'Peluang prediksi',
            data: points.map((point) =>
              point.probability === null ? null : point.probability * 100
            ),
            borderColor: CHART_THEME.sage,
            backgroundColor: alpha(CHART_THEME.sage, 0.12),
            borderWidth: 2,
            tension: 0.3,
            pointRadius: 3,
            pointHoverRadius: 5,
            yAxisID: 'y'
          },
          ...(hasActual
            ? [
                {
                  type: 'bar',
                  label: 'Aktual D0–D2 (3 hari)',
                  data: points.map((point) => point.actualNextDay),
                  backgroundColor: alpha(CHART_THEME.coral, 0.35),
                  borderRadius: 3,
                  barPercentage: 0.5,
                  yAxisID: 'y1'
                }
              ]
            : [])
        ]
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
            borderWidth: 1,
            callbacks: {
              label: (context) => {
                const point = points[context.dataIndex];
                if (!point) return '';
                if (context.dataset.yAxisID === 'y1') {
                  return point.actualNextDay === null
                    ? 'Aktual: belum tersedia'
                    : `Aktual: ${point.actualNextDay ? 'Ada hotspot' : 'Tidak ada'}`;
                }
                const value = point.probability === null
                  ? '—'
                  : `${(point.probability * 100).toFixed(1)}%`;
                return `Peluang: ${value} · ${point.tier || '—'}`;
              }
            }
          }
        },
        scales: {
          x: {
            ticks: { color: CHART_THEME.axis },
            grid: { display: false }
          },
          y: {
            min: 0,
            max: yMax,
            position: 'left',
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid },
            title: { display: true, text: 'Peluang (%)', color: CHART_THEME.muted }
          },
          y1: hasActual
            ? {
                min: 0,
                max: 1,
                position: 'right',
                ticks: { color: CHART_THEME.axis, stepSize: 1 },
                grid: { drawOnChartArea: false },
                title: { display: true, text: 'Aktual', color: CHART_THEME.muted }
              }
            : { display: false }
        }
      }
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [history, hasProvince, points.length, yMax, hasActual]);

  if (!hasProvince) {
    return <p className="fs-risk-trend__empty">Pilih provinsi untuk melihat tren prediksi.</p>;
  }

  if (loading) {
    return <p className="fs-risk-trend__empty">Memuat riwayat prediksi…</p>;
  }

  if (!points.length) {
    return (
      <p className="fs-risk-trend__empty">
        Belum ada riwayat prediksi untuk {province}.
      </p>
    );
  }

  return (
    <div className="fs-risk-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}

