import React, { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { fetchSeries } from '../services/riskService';
import { CHART_THEME, alpha } from './dashboard/chartTheme';

const METRICS = ['hotspot_count', 'frp_max', 'scar_pixels_30d'];

function formatDateLabel(iso) {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short'
  }).format(date);
}

function startDate(endDate, days = 29) {
  if (!endDate) return null;
  const end = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(end.getTime())) return null;
  end.setDate(end.getDate() - days);
  return end.toISOString().slice(0, 10);
}

export default function RiskFeatureSeriesChart({ province, endDate, days = 30 }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const [state, setState] = useState({ loading: false, data: null, error: null });

  useEffect(() => {
    if (!province || !endDate) {
      setState({ loading: false, data: null, error: null });
      return undefined;
    }

    let active = true;
    setState({ loading: true, data: null, error: null });

    fetchSeries({
      province,
      metrics: METRICS,
      start: startDate(endDate, days - 1),
      end: endDate
    }).then((data) => {
      if (!active) return;
      setState({
        loading: false,
        data,
        error: data ? null : 'Data series belum tersedia.'
      });
    });

    return () => {
      active = false;
    };
  }, [province, endDate, days]);

  useEffect(() => {
    if (!canvasRef.current || !state.data?.points?.length) return undefined;
    if (chartRef.current) chartRef.current.destroy();

    const points = state.data.points;

    chartRef.current = new Chart(canvasRef.current, {
      type: 'line',
      data: {
        labels: points.map((point) => formatDateLabel(point.date)),
        datasets: [
          {
            type: 'bar',
            label: 'Jumlah hotspot',
            data: points.map((point) => point.hotspot_count),
            backgroundColor: alpha(CHART_THEME.amber, 0.55),
            borderRadius: 3,
            barPercentage: 0.6,
            yAxisID: 'y'
          },
          {
            label: 'Bekas terbakar 30 hari',
            data: points.map((point) => point.scar_pixels_30d),
            borderColor: CHART_THEME.teal,
            backgroundColor: alpha(CHART_THEME.teal, 0.12),
            borderWidth: 2,
            tension: 0.3,
            pointRadius: 2,
            yAxisID: 'y'
          },
          {
            label: 'FRP maks',
            data: points.map((point) => point.frp_max),
            borderColor: CHART_THEME.coral,
            backgroundColor: alpha(CHART_THEME.coral, 0.12),
            borderWidth: 2,
            tension: 0.3,
            pointRadius: 2,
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
            position: 'left',
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid },
            title: { display: true, text: 'Hotspot / bekas terbakar', color: CHART_THEME.muted }
          },
          y1: {
            position: 'right',
            ticks: { color: CHART_THEME.axis },
            grid: { drawOnChartArea: false },
            title: { display: true, text: 'FRP maks', color: CHART_THEME.muted }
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
  }, [state.data]);

  if (!province || !endDate) {
    return <p className="fs-risk-trend__empty">Pilih provinsi untuk melihat fitur harian.</p>;
  }

  if (state.loading) {
    return <p className="fs-risk-trend__empty">Memuat fitur harian…</p>;
  }

  if (!state.data?.points?.length) {
    return (
      <p className="fs-risk-trend__empty">
        {state.error || 'Belum ada data fitur untuk provinsi ini.'}
      </p>
    );
  }

  return (
    <div className="fs-risk-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}

