import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { CHART_THEME, RISK_LEVEL_COLORS } from './chartTheme';

const RISK_COLORS = RISK_LEVEL_COLORS;

export default function TopRiskProvinces({ rows = [], onSelectProvince }) {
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
            label: 'Composite risk',
            data: sorted.map((row) => row.compositeRiskScore),
            backgroundColor: sorted.map((row) => RISK_COLORS[row.riskLevel] || CHART_THEME.teal),
            borderRadius: 4,
            barPercentage: 0.7
          }
        ]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: CHART_THEME.tooltipBg,
            borderColor: CHART_THEME.tooltipBorder,
            borderWidth: 1,
            callbacks: {
              afterLabel: (context) => {
                const row = sorted[context.dataIndex];
                if (!row) return '';
                return `Fire ${row.fireRiskScore ?? 'â€”'} Â· Air ${row.airQualityRiskScore ?? 'â€”'} Â· ${row.riskLevel}`;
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
    return <p className="fs-gold-empty">Belum ada data risiko provinsi.</p>;
  }

  return (
    <div className="fs-gold-chart fs-gold-chart--tall">
      <canvas ref={canvasRef} />
    </div>
  );
}

