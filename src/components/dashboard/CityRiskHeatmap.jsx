import React, { useMemo } from 'react';
import { heatmapColor } from './chartTheme';

function formatDateLabel(iso) {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short' }).format(date);
}

function colorForScore(score) {
  return heatmapColor(score, 100);
}

export default function CityRiskHeatmap({ rows = [] }) {
  const { dates, cities, lookup } = useMemo(() => {
    const dates = [...new Set(rows.map((row) => row.date))].sort();
    const stats = new Map();

    rows.forEach((row) => {
      if (!stats.has(row.location)) {
        stats.set(row.location, {
          location: row.location,
          province: row.province,
          total: 0,
          count: 0
        });
      }
      const entry = stats.get(row.location);
      entry.total += Number(row.compositeRiskScore) || 0;
      entry.count += 1;
    });

    const cities = [...stats.values()]
      .map((entry) => ({
        location: entry.location,
        province: entry.province,
        average: entry.count ? entry.total / entry.count : 0
      }))
      .sort((a, b) => b.average - a.average);

    const lookup = new Map(
      rows.map((row) => [`${row.location}|${row.date}`, row])
    );

    return { dates, cities, lookup };
  }, [rows]);

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data heatmap risiko.</p>;
  }

  return (
    <div className="fs-gold-heatmap">
      <div className="fs-gold-heatmap__scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Kota</th>
              {dates.map((date) => (
                <th key={date} scope="col">{formatDateLabel(date)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cities.map((city) => (
              <tr key={city.location}>
                <th scope="row">
                  {city.location}
                  <small>{city.province}</small>
                </th>
                {dates.map((date) => {
                  const cell = lookup.get(`${city.location}|${date}`);
                  return (
                    <td key={date}>
                      <span
                        className="fs-gold-heatmap__cell"
                        style={{
                          background: cell
        ? colorForScore(cell.compositeRiskScore)
        : 'rgba(214, 232, 176, 0.05)'
                        }}
                        title={
                          cell
                            ? `${city.location} · ${date} · skor ${cell.compositeRiskScore} (${cell.riskLevel})`
                            : 'Tidak ada data'
                        }
                      >
                        {cell ? Math.round(cell.compositeRiskScore) : '—'}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="fs-gold-heatmap__legend">
        <span>Rendah</span>
        <i className="is-low" />
        <i className="is-mid" />
        <i className="is-high" />
        <span>Tinggi</span>
      </div>
    </div>
  );
}
