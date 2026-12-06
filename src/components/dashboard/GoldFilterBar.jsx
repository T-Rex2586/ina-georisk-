import React from 'react';
import { RefreshCw } from 'lucide-react';

export function formatDateLong(iso) {
  if (!iso) return '—';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

export function formatPeriod(min, max) {
  if (!min || !max) return '—';
  return `${formatDateLong(min)} – ${formatDateLong(max)}`;
}

export default function GoldFilterBar({
  meta,
  filters,
  setFilters,
  source,
  loading,
  onRefresh
}) {
  const provinces = meta?.provinces || [];
  const sourceLabel =
    source === 'live' ? 'Live Gold' : source === 'fixture' ? 'Snapshot (dev)' : 'Snapshot';
  const sourceClass = source === 'live' ? 'is-live' : 'is-snapshot';

  const handleFrom = (event) => {
    const nextFrom = event.target.value;
    setFilters((previous) => {
      const next = { ...previous, from: nextFrom };
      if (nextFrom && previous.to && nextFrom > previous.to) {
        next.to = nextFrom;
      }
      return next;
    });
  };

  const handleTo = (event) => {
    const nextTo = event.target.value;
    setFilters((previous) => {
      const next = { ...previous, to: nextTo };
      if (nextTo && previous.from && nextTo < previous.from) {
        next.from = nextTo;
      }
      return next;
    });
  };

  const handleProvince = (event) => {
    setFilters((previous) => ({ ...previous, province: event.target.value }));
  };

  return (
    <div className="fs-gold-toolbar">
      <div className="fs-gold-filters">
        <label>
          Dari
          <input
            type="date"
            value={filters.from}
            min={meta?.dateRange?.min || undefined}
            max={filters.to || meta?.dateRange?.max || undefined}
            onChange={handleFrom}
          />
        </label>
        <label>
          Sampai
          <input
            type="date"
            value={filters.to}
            min={filters.from || meta?.dateRange?.min || undefined}
            max={meta?.dateRange?.max || undefined}
            onChange={handleTo}
          />
        </label>
        <label>
          Provinsi
          <select value={filters.province} onChange={handleProvince}>
            <option value="all">Semua provinsi</option>
            {provinces.map((province) => (
              <option key={province.provinceKey} value={province.province}>
                {province.province}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="fs-gold-toolbar__right">
        <span className={`fs-gold-source ${sourceClass}`}>
          <span className="fs-gold-source__dot" />
          {sourceLabel}
        </span>
        <span className="fs-gold-period">
          {formatPeriod(meta?.dateRange?.min, meta?.dateRange?.max)}
        </span>
        <button type="button" className="fs-gold-button" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'is-spinning' : ''} /> Refresh
        </button>
      </div>
    </div>
  );
}
