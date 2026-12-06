import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import {
  formatPercent,
  percentLabelsPlugin,
  percentLegendLabels,
  withPercentages
} from './chartPercentUtils';
import { CHART_THEME, HOTSPOT_INTENSITY_COLORS } from './chartTheme';

const COLORS = HOTSPOT_INTENSITY_COLORS;

export default function HotspotIntensityChart({ rows = [] }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    const data = withPercentages(rows);
    const colors = data.map(
      (row) => COLORS[row.intensityClass] || CHART_THEME.teal
    );
    const percentages = data.map((row) => row.percentage);

    chartRef.current = new Chart(canvasRef.current, {
      type: 'doughnut',
      data: {
        labels: data.map((row) => row.intensityClass),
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
              color: CHART_THEME.legend,
              usePointStyle: true,
              boxWidth: 10,
              generateLabels: () =>
                percentLegendLabels(data, colors, 'intensityClass')
            }
          },
          tooltip: {
            backgroundColor: CHART_THEME.tooltipBg,
            borderColor: CHART_THEME.tooltipBorder,
            borderWidth: 1,
            callbacks: {
              label: (context) => {
                const row = data[context.dataIndex];
                return `${row.intensityClass}: ${row.count} (${formatPercent(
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
    return <p className="fs-gold-empty">Belum ada titik panas pada rentang ini.</p>;
  }

  return (
    <div className="fs-gold-chart">
      <canvas ref={canvasRef} />
    </div>
  );
}
