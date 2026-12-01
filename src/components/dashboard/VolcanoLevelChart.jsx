import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import {
  formatPercent,
  percentLabelsPlugin,
  percentLegendLabels,
  withPercentages
} from './chartPercentUtils';

const LEVEL_COLORS = {
  4: '#e5484d',
  3: '#f08c3a',
  2: '#e3b341',
  1: '#6fbf73'
};

function colorForLevel(levelRank) {
  return LEVEL_COLORS[levelRank] || '#8fb8d8';
}

export default function VolcanoLevelChart({ rows = [] }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const data = withPercentages(rows);
    const colors = data.map((row) => colorForLevel(row.levelRank));
    const percentages = data.map((row) => row.percentage);

    chartRef.current = new Chart(canvasRef.current, {
      type: 'doughnut',
      data: {
        labels: data.map((row) => row.activityLevel),
        datasets: [
          {
            data: data.map((row) => row.count),
            backgroundColor: colors,
            borderWidth: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '68%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#e9ede3',
              usePointStyle: true,
              boxWidth: 10,
              generateLabels: () =>
                percentLegendLabels(data, colors, 'activityLevel')
            }
          },
          tooltip: {
            callbacks: {
              label: (context) => {
                const row = data[context.dataIndex];
                return `${row.activityLevel}: ${row.count} (${formatPercent(
                  row.percentage,
                  1
                )})`;
              }
            }
          }
        }
      },
      plugins: [percentLabelsPlugin(percentages)]
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [rows]);

  if (!rows.length || rows.every((row) => !row.count)) {
    return <p className="fs-gold-empty">Belum ada data level gunung api.</p>;
  }

  return (
    <div className="fs-gold-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}
