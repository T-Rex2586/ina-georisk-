import React, { useMemo } from 'react';
import HorizontalBarChart from './HorizontalBarChart';
import { CHART_THEME, VOLCANO_LEVEL_COLORS } from './chartTheme';

const LIMIT = 10;

function aggregateByProvince(items) {
  const provinces = new Map();
  items.forEach((item) => {
    const key = item.province || 'Tidak diketahui';
    const current = provinces.get(key) || {
      province: key,
      count: 0,
      maxLevel: null
    };
    current.count += 1;
    if (
      item.levelRank !== null &&
      item.levelRank !== undefined &&
      (current.maxLevel === null || item.levelRank > current.maxLevel)
    ) {
      current.maxLevel = item.levelRank;
    }
    provinces.set(key, current);
  });
  return [...provinces.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, LIMIT);
}

export default function VolcanoProvinceChart({ items = [] }) {
  const data = useMemo(() => aggregateByProvince(items), [items]);
  const labels = useMemo(() => data.map((row) => row.province), [data]);
  const values = useMemo(() => data.map((row) => row.count), [data]);
  const colors = useMemo(
    () => data.map((row) => VOLCANO_LEVEL_COLORS[row.maxLevel] || CHART_THEME.teal),
    [data]
  );

  return (
    <HorizontalBarChart
      labels={labels}
      values={values}
      color={colors}
      valueSuffix=" gunung"
      axisTitle="Jumlah gunung api"
      emptyText="Belum ada data gunung api per provinsi."
      tall
    />
  );
}
