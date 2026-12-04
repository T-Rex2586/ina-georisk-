import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { CHART_THEME, alpha } from './chartTheme';

export default function RiskDecompositionChart({ rows = [], onSelectProvince }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const sorted = [...rows]
      .sort((a, b) => b.compositeRiskScore - a.compositeRiskScore)
      .slice(0, 10);

    chartRef.current = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels: sorted.map((row) => row.province),
        datasets: [
          {
            label: 'Fire risk',
            data: sorted.map((row) => row.fireRiskScore),
            backgroundColor: alpha(CHART_THEME.coral, 0.75),
            borderRadius: 4,
            barPercentage: 0.75
          },
          {
            label: 'Air risk',
            data: sorted.map((row) => row.airQualityRiskScore),
            backgroundColor: alpha(CHART_THEME.teal, 0.75),
            borderRadius: 4,
            barPercentage: 0.75
          }
        ]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: { color: CHART_THEME.legend, usePointStyle: true, boxWidth: 10 }
          },
          tooltip: {
            backgroundColor: CHART_THEME.tooltipBg,
            borderColor: CHART_THEME.tooltipBorder,
            borderWidth: 1,
            callbacks: {
              afterBody: (context) => {
                const row = sorted[context[0]?.dataIndex];
                if (!row) return '';
                return `Composite ${row.compositeRiskScore ?? '—'} · ${row.riskLevel}`;
              }
            }
          }
        },
        scales: {
          x: {
            min: 0,
            max: 100,
            ticks: { color: CHART_THEME.axis },
            grid: { color: CHART_THEME.grid }
          },
          y: {
            ticks: { color: CHART_THEME.text },
            grid: { display: false }
          }
        },
        onClick: (_event, elements) => {
          if (!onSelectProvince || !elements.length) return;
          const row = sorted[elements[0].index];
          if (row) onSelectProvince(row.province);
        }
      }
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [rows, onSelectProvince]);

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data dekomposisi risiko.</p>;
  }

  return (
    <div className="fs-gold-chart fs-gold-chart--tall">
      <canvas ref={canvasRef} />
    </div>
  );
}
