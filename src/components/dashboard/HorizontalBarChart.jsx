import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { CHART_THEME } from './chartTheme';

export default function HorizontalBarChart({
  labels = [],
  values = [],
  color = CHART_THEME.sage,
  valueSuffix = '',
  axisTitle = '',
  emptyText = 'Belum ada data.',
  tall = false
}) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();

    chartRef.current = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            data: values,
            backgroundColor: color,
            borderRadius: 4,
            barPercentage: 0.72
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
              label: (context) => `${context.parsed.x}${valueSuffix}`
            }
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            ticks: { color: CHART_THEME.axis, precision: 0 },
            grid: { color: CHART_THEME.grid },
            title: axisTitle
              ? { display: true, text: axisTitle, color: CHART_THEME.muted }
              : { display: false }
          },
          y: {
            ticks: { color: CHART_THEME.axis, autoSkip: false },
            grid: { display: false }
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
  }, [labels, values, color, valueSuffix, axisTitle]);

  if (!labels.length) {
    return <p className="fs-gold-empty">{emptyText}</p>;
  }

  return (
    <div className={`fs-gold-chart${tall ? ' fs-gold-chart--tall' : ''}`}>
      <canvas ref={canvasRef} />
    </div>
  );
}
