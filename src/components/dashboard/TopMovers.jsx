import React, { useMemo } from 'react';

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short'
  }).format(date);
}

function formatDelta(value) {
  const numeric = Number(value) || 0;
  return `${numeric > 0 ? '+' : ''}${numeric.toFixed(1)}`;
}

export default function TopMovers({ rows = [], onSelectProvince }) {
  const movers = useMemo(() => {
    const byProvince = new Map();

    rows.forEach((row) => {
      if (!byProvince.has(row.province)) byProvince.set(row.province, []);
      byProvince.get(row.province).push(row);
    });

    const list = [];
    byProvince.forEach((entries, province) => {
      const sorted = [...entries].sort((a, b) => `${a.date}`.localeCompare(`${b.date}`));
      if (sorted.length < 2) return;
      const latest = sorted[sorted.length - 1];
      const previous = sorted[sorted.length - 2];
      const delta =
        (Number(latest.compositeRiskScore) || 0) -
        (Number(previous.compositeRiskScore) || 0);
      list.push({ province, latest, previous, delta });
    });

    return list.sort((a, b) => b.delta - a.delta);
  }, [rows]);

  if (!movers.length) {
    return (
      <p className="fs-gold-empty">
        Butuh minimal dua tanggal data untuk menghitung perubahan risiko.
      </p>
    );
  }

  const worsening = movers.filter((item) => item.delta > 0).slice(0, 5);
  const improving = movers
    .filter((item) => item.delta < 0)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 5);

  const renderList = (items, tone) => {
    if (!items.length) {
      return <p className="fs-gold-empty">Tidak ada perubahan signifikan.</p>;
    }

    return (
      <div className="fs-gold-movers__list">
        {items.map((item) => (
          <button
            key={item.province}
            type="button"
            className={`fs-gold-mover fs-gold-mover--${tone}`}
            onClick={() => onSelectProvince?.(item.province)}
          >
            <span>
              <strong>{item.province}</strong>
              <small>
                {formatDateTime(item.previous.date)} → {formatDateTime(item.latest.date)} ·{' '}
                {item.latest.riskLevel}
              </small>
            </span>
            <b>{formatDelta(item.delta)}</b>
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="fs-gold-movers">
      <div>
        <h4>Risiko meningkat</h4>
        {renderList(worsening, 'up')}
      </div>
      <div>
        <h4>Risiko menurun</h4>
        {renderList(improving, 'down')}
      </div>
    </div>
  );
}
