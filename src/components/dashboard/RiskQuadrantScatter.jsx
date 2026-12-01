import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';

const RISK_COLORS = {
  Rendah: '#6fbf73',
  Sedang: '#e3b341',
  Tinggi: '#e5484d'
};

const quadrantPlugin = {
  id: 'riskQuadrant',
  beforeDraw(chart) {
    const { ctx, chartArea, scales } = chart;
    if (!chartArea || !scales.x || !scales.y) return;

    const xLine = scales.x.getPixelForValue(50);
    const yLine = scales.y.getPixelForValue(50);

    ctx.save();
    ctx.strokeStyle = 'rgba(233, 237, 227, 0.22)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(xLine, chartArea.top);
    ctx.lineTo(xLine, chartArea.bottom);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(chartArea.left, yLine);
    ctx.lineTo(chartArea.right, yLine);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(233, 237, 227, 0.38)';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('Air-driven', chartArea.left + 8, chartArea.top + 16);
    ctx.fillText('Keduanya', chartArea.right - 78, chartArea.top + 16);
    ctx.fillText('Rendah', chartArea.left + 8, chartArea.bottom - 8);
    ctx.fillText('Fire-driven', chartArea.right - 84, chartArea.bottom - 8);
    ctx.restore();
  }
};

export default function RiskQuadrantScatter({ rows = [], onSelectProvince }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const points = rows.map((row) => ({
      x: Number(row.fireRiskScore) || 0,
      y: Number(row.airQualityRiskScore) || 0,
      meta: row
    }));

    chartRef.current = new Chart(canvasRef.current, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: 'Provinsi',
            data: points,
            pointRadius: 6,
            pointHoverRadius: 8,
            pointBackgroundColor: points.map(
              (point) => RISK_COLORS[point.meta.riskLevel] || '#8fb8d8'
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
                return `${row.province} · Fire ${row.fireRiskScore ?? '—'} · Air ${row.airQualityRiskScore ?? '—'} · Composite ${row.compositeRiskScore ?? '—'} (${row.riskLevel})`;
              }
            }
          }
        },
        scales: {
          x: {
            min: 0,
            max: 100,
            title: { display: true, text: 'Fire risk', color: '#a6b5aa' },
            ticks: { color: '#a6b5aa' },
            grid: { color: 'rgba(233, 237, 227, 0.06)' }
          },
          y: {
            min: 0,
            max: 100,
            title: { display: true, text: 'Air risk', color: '#a6b5aa' },
            ticks: { color: '#a6b5aa' },
            grid: { color: 'rgba(233, 237, 227, 0.06)' }
          }
        },
        onClick: (_event, elements) => {
          if (!onSelectProvince || !elements.length) return;
          const point = points[elements[0].index];
          if (point?.meta) onSelectProvince(point.meta.province);
        }
      },
      plugins: [quadrantPlugin]
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [rows, onSelectProvince]);

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data kuadran risiko.</p>;
  }

  return (
    <div className="fs-gold-chart fs-gold-chart--quadrant">
      <canvas ref={canvasRef} />
    </div>
  );
}
