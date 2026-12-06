export const CHART_THEME = {
  text: '#dbe4d8',
  muted: '#9fb0a4',
  axis: '#9fb0a4',
  grid: 'rgba(214, 232, 176, 0.07)',
  gridSoft: 'rgba(214, 232, 176, 0.04)',
  tooltipBg: 'rgba(6, 17, 12, 0.96)',
  tooltipBorder: 'rgba(214, 232, 176, 0.22)',
  legend: '#dbe4d8',
  sage: '#cfe3a8',
  teal: '#6fc3b0',
  amber: '#e6c06a',
  coral: '#e08a6f',
  red: '#d96b6b',
  blue: '#8fb8d8',
  green: '#8fd79c'
};

export const SERIES_COLORS = [
  CHART_THEME.sage,
  CHART_THEME.teal,
  CHART_THEME.amber,
  CHART_THEME.coral,
  CHART_THEME.red,
  CHART_THEME.blue
];

export const HOTSPOT_INTENSITY_COLORS = {
  Rendah: CHART_THEME.sage,
  Sedang: CHART_THEME.amber,
  Tinggi: CHART_THEME.coral
};

export const AQI_CATEGORY_COLORS = {
  Baik: CHART_THEME.green,
  Sedang: CHART_THEME.amber,
  'Tidak Sehat (Sensitif)': CHART_THEME.coral,
  'Tidak Sehat': CHART_THEME.red
};

export const VOLCANO_LEVEL_COLORS = {
  4: CHART_THEME.red,
  3: CHART_THEME.coral,
  2: CHART_THEME.amber,
  1: CHART_THEME.sage
};

export const RISK_LEVEL_COLORS = {
  Rendah: CHART_THEME.green,
  Sedang: CHART_THEME.amber,
  Tinggi: CHART_THEME.red
};

export function alpha(hex, opacity) {
  const normalized = String(hex).replace('#', '');
  if (normalized.length !== 6) return hex;
  const red = parseInt(normalized.slice(0, 2), 16);
  const green = parseInt(normalized.slice(2, 4), 16);
  const blue = parseInt(normalized.slice(4, 6), 16);
  if ([red, green, blue].some((value) => Number.isNaN(value))) return hex;
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

function hexToRgb(hex) {
  const normalized = String(hex).replace('#', '');
  return {
    red: parseInt(normalized.slice(0, 2), 16),
    green: parseInt(normalized.slice(2, 4), 16),
    blue: parseInt(normalized.slice(4, 6), 16)
  };
}

function mixColor(from, to, ratio) {
  return {
    red: Math.round(from.red + (to.red - from.red) * ratio),
    green: Math.round(from.green + (to.green - from.green) * ratio),
    blue: Math.round(from.blue + (to.blue - from.blue) * ratio)
  };
}

export function heatmapColor(value, maxValue) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 'rgba(214, 232, 176, 0.05)';
  const normalized = Math.max(0, Math.min(1, numeric / Math.max(1, maxValue)));
  const low = hexToRgb(CHART_THEME.sage);
  const mid = hexToRgb(CHART_THEME.amber);
  const high = hexToRgb(CHART_THEME.coral);
  const color =
    normalized <= 0.5
      ? mixColor(low, mid, normalized * 2)
      : mixColor(mid, high, (normalized - 0.5) * 2);
  return `rgba(${color.red}, ${color.green}, ${color.blue}, 0.82)`;
}
