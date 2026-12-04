import { CHART_THEME } from './chartTheme';

export function withPercentages(rows, countKey = 'count') {
  const total = rows.reduce(
    (sum, row) => sum + (Number(row[countKey]) || 0),
    0
  );

  return rows.map((row) => ({
    ...row,
    percentage:
      total > 0 ? ((Number(row[countKey]) || 0) / total) * 100 : 0
  }));
}

export function formatPercent(value, digits = 0) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0%';
  return `${numeric.toLocaleString('id-ID', {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0
  })}%`;
}

export function percentLabelsPlugin(percentages, { threshold = 5 } = {}) {
  return {
    id: 'percentLabels',
    afterDatasetsDraw(chart) {
      const meta = chart.getDatasetMeta(0);
      if (!meta?.data) return;

      const { ctx } = chart;

      meta.data.forEach((arc, index) => {
        const percentage = percentages[index] ?? 0;
        if (percentage < threshold) return;

        const position = arc.tooltipPosition();
        const label = formatPercent(percentage, 0);

        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(6, 17, 12, 0.75)';
        ctx.shadowBlur = 3;
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(6, 17, 12, 0.45)';
        ctx.strokeText(label, position.x, position.y);
        ctx.fillText(label, position.x, position.y);
        ctx.restore();
      });
    }
  };
}

export function percentLegendLabels(items, colors, labelKey) {
  return items.map((item, index) => ({
    text: `${item[labelKey]} (${formatPercent(item.percentage, 0)})`,
    fillStyle: colors[index],
    strokeStyle: colors[index],
    fontColor: CHART_THEME.legend,
    pointStyle: 'circle',
    lineWidth: 0,
    hidden: false,
    index,
    datasetIndex: 0
  }));
}
