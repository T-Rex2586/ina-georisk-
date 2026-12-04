import React, { useMemo } from 'react';
import HorizontalBarChart from './HorizontalBarChart';
import { CHART_THEME } from './chartTheme';

const LIMIT = 10;

function aggregateByProvince(rows) {
  const counts = new Map();
  rows.forEach((row) => {
    const key = row.provinceApprox || 'Tidak diketahui';
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, LIMIT);
}

export default function HotspotProvinceChart({ rows = [] }) {
  const data = useMemo(() => aggregateByProvince(rows), [rows]);
  const labels = useMemo(() => data.map(([province]) => province), [data]);
  const values = useMemo(() => data.map(([, count]) => count), [data]);

  return (
    <HorizontalBarChart
      labels={labels}
      values={values}
      color={CHART_THEME.amber}
      valueSuffix=" titik"
      axisTitle="Jumlah titik panas"
      emptyText="Belum ada data titik panas per provinsi."
      tall
    />
  );
}
