import React, { useMemo } from 'react';
import HorizontalBarChart from './HorizontalBarChart';
import { AQI_CATEGORY_COLORS, CHART_THEME } from './chartTheme';

const LIMIT = 10;

function selectTop(rows) {
  return rows
    .filter((row) => Number.isFinite(Number(row.usAqi)))
    .sort((a, b) => Number(b.usAqi) - Number(a.usAqi))
    .slice(0, LIMIT);
}

export default function TopAqiProvincesChart({ rows = [] }) {
  const data = useMemo(() => selectTop(rows), [rows]);
  const labels = useMemo(
    () => data.map((row) => row.province || 'Tidak diketahui'),
    [data]
  );
  const values = useMemo(() => data.map((row) => Number(row.usAqi)), [data]);
  const colors = useMemo(
    () => data.map((row) => AQI_CATEGORY_COLORS[row.aqiCategory] || CHART_THEME.teal),
    [data]
  );

  return (
    <HorizontalBarChart
      labels={labels}
      values={values}
      color={colors}
      valueSuffix=" AQI"
      axisTitle="AQI"
      emptyText="Belum ada data AQI provinsi."
      tall
    />
  );
}
