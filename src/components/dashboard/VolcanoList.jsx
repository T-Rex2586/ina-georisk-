import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const PAGE_SIZE = 8;

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

function levelClass(levelRank) {
  return `fs-gold-volcano-level fs-gold-volcano-level--${levelRank || 0}`;
}

export default function VolcanoList({ items = [] }) {
  const [page, setPage] = useState(0);

  const sorted = useMemo(
    () =>
      [...items].sort(
        (a, b) => (b.levelRank ?? 0) - (a.levelRank ?? 0)
      ),
    [items]
  );

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(
    currentPage * PAGE_SIZE,
    currentPage * PAGE_SIZE + PAGE_SIZE
  );

  useEffect(() => {
    setPage(0);
  }, [items]);

  if (!items.length) {
    return <p className="fs-gold-empty">Belum ada data gunung api.</p>;
  }

  return (
    <div className="fs-gold-volcano-table-wrap">
      <div className="fs-gold-table-scroll fs-gold-volcano-scroll">
        <table className="fs-gold-table fs-gold-table--volcano">
          <thead>
            <tr>
              <th>Gunung</th>
              <th>Provinsi</th>
              <th>Level</th>
              <th>Diperbarui</th>
              <th>Laporan</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((item) => (
              <tr
                key={`${item.volcanoName}-${item.scrapedAtUtc || item.scrapedDate}`}
                className={item.isHighAlert ? 'is-high-alert' : undefined}
              >
                <td>{item.volcanoName}</td>
                <td>{item.province}</td>
                <td>
                  <span className={levelClass(item.levelRank)}>{item.activityLevel}</span>
                </td>
                <td>{formatDateTime(item.scrapedAtUtc)}</td>
                <td>
                  {item.detailUrl ? (
                    <a
                      className="fs-gold-text-link"
                      href={item.detailUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Detail
                    </a>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="fs-gold-pagination">
        <button
          type="button"
          className="fs-gold-button"
          onClick={() => setPage((value) => Math.max(0, value - 1))}
          disabled={currentPage === 0}
        >
          <ChevronLeft size={14} /> Sebelumnya
        </button>
        <span>
          Halaman {currentPage + 1} dari {pageCount} · {sorted.length} gunung
        </span>
        <button
          type="button"
          className="fs-gold-button"
          onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
          disabled={currentPage >= pageCount - 1}
        >
          Berikutnya <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
