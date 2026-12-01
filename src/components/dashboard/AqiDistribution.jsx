import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import {
  formatPercent,
  percentLabelsPlugin,
  percentLegendLabels,
  withPercentages
} from './chartPercentUtils';

const COLORS = {
  Baik: '#6fbf73',
  Sedang: '#e3b341',
  'Tidak Sehat (Sensitif)': '#f08c3a',
  'Tidak Sehat': '#e5484d'
};

export default function AqiDistribution({ rows = [] }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const data = withPercentages(rows);
    const colors = data.map((row) => COLORS[row.aqiCategory] || '#8fb8d8');
    const percentages = data.map((row) => row.percentage);

    chartRef.current = new Chart(canvasRef.current, {
      type: 'doughnut',
      data: {
        labels: data.map((row) => row.aqiCategory),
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
                percentLegendLabels(data, colors, 'aqiCategory')
            }
          },
          tooltip: {
            callbacks: {
              label: (context) => {
                const row = data[context.dataIndex];
                return `${row.aqiCategory}: ${row.count} (${formatPercent(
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

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data kategori AQI.</p>;
  }

  return (
    <div className="fs-gold-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}
