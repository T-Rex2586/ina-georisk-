import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function parseKey(key) {
  const [year, month, day] = String(key).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function toKey(date) {
  return date.toISOString().slice(0, 10);
}

function formatShort(key) {
  if (!key) return '—';
  const date = parseKey(key);
  if (Number.isNaN(date.getTime())) return String(key);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(date);
}

function formatMonth(year, month) {
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(year, month, 1)));
}

function buildMonthCells(year, month, min, max) {
  const first = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: offset }, (_, index) => ({ empty: true, id: `lead-${index}` }));

  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = toKey(new Date(Date.UTC(year, month, day)));
    // Hanya tanggal di dalam rentang data Azure yang boleh dipilih.
    const outside = (min && key < min) || (max && key > max);
    cells.push({ empty: false, id: key, key, day, outside });
  }

  return cells;
}

/**
 * Pemilih rentang tanggal lintas bulan.
 * Semua bulan yang punya data ditampilkan bertumpuk; klik pertama menentukan
 * tanggal mulai, klik kedua menentukan tanggal selesai. Panel baru ditutup
 * lewat tombol "Selesai" (atau Escape / klik di luar).
 */
export default function DateRangePicker({ start, end, min, max, resetStart, resetEnd, onChange }) {
  const rootRef = useRef(null);
  const [openField, setOpenField] = useState(null); // 'start' | 'end' | null
  const [mode, setMode] = useState('start'); // 'start' | 'end'

  const open = openField !== null;

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') setOpenField(null);
    };
    const onPointerDown = event => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpenField(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  useEffect(() => {
    const scroller = rootRef.current?.closest('.fs-map-panel');
    if (!scroller) return undefined;
    scroller.classList.toggle('has-floating-popover', open);
    return () => scroller.classList.remove('has-floating-popover');
  }, [open]);

  const months = useMemo(() => {
    const fallback = new Date();
    const firstKey = min || start;
    const lastKey = max || end || firstKey;
    const first = firstKey ? parseKey(firstKey) : fallback;
    const last = lastKey ? parseKey(lastKey) : first;

    if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime())) {
      return [{ year: fallback.getUTCFullYear(), month: fallback.getUTCMonth() }];
    }

    let year = first.getUTCFullYear();
    let month = first.getUTCMonth();
    const lastIndex = last.getUTCFullYear() * 12 + last.getUTCMonth();
    const list = [];

    while (year * 12 + month <= lastIndex && list.length < 12) {
      list.push({ year, month });
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
    }

    return list.length
      ? list
      : [{ year: fallback.getUTCFullYear(), month: fallback.getUTCMonth() }];
  }, [min, max, start, end]);

  const openPicker = field => {
    if (openField === field) {
      setOpenField(null);
      return;
    }
    setOpenField(field);
    setMode(field === 'end' && start ? 'end' : 'start');
  };

  const pick = key => {
    if (mode === 'end' && start) {
      if (key < start) onChange({ start: key, end: start });
      else onChange({ start, end: key });
      setMode('start');
      return;
    }
    // Klik pertama: jadikan tanggal mulai sekaligus selesai (rentang satu hari),
    // lalu tunggu klik kedua untuk memperpanjang rentang.
    onChange({ start: key, end: key });
    setMode('end');
  };

  const reset = () => {
    const from = resetStart || min;
    const to = resetEnd || max;
    if (from && to) onChange({ start: from, end: to });
    setMode('start');
    setOpenField(null);
  };

  const rangeDays = start && end
    ? Math.round((parseKey(end).getTime() - parseKey(start).getTime()) / 86400000) + 1
    : 0;

  const summary = mode === 'end' && start
    ? (<>Mulai <b>{formatShort(start)}</b> · pilih tanggal selesai</>)
    : start && end
      ? (<><b>{formatShort(start)}</b> → <b>{formatShort(end)}</b> · {rangeDays} hari</>)
      : 'Pilih tanggal mulai';

  return (
    <div className="fs-date-filter" ref={rootRef}>
      <div className="fs-date-filter__fields">
        <button
          type="button"
          className={`fs-date-filter__trigger ${openField === 'start' ? 'is-open' : ''}`}
          onClick={() => openPicker('start')}
          aria-expanded={openField === 'start'}
        >
          <CalendarDays size={12} />
          <span>
            <em>Mulai</em>
            <b>{formatShort(start)}</b>
          </span>
        </button>
        <button
          type="button"
          className={`fs-date-filter__trigger ${openField === 'end' ? 'is-open' : ''}`}
          onClick={() => openPicker('end')}
          aria-expanded={openField === 'end'}
        >
          <CalendarDays size={12} />
          <span>
            <em>Selesai</em>
            <b>{formatShort(end)}</b>
          </span>
        </button>
      </div>

      {open && (
        <div className="fs-date-filter__panel">
          <p className="fs-date-filter__mode">{summary}</p>

          {min && max && (
            <p className="fs-date-filter__range">
              Data tersedia {formatShort(min)} – {formatShort(max)}
            </p>
          )}

          <div className="fs-date-filter__months">
            {months.map(({ year, month }) => {
              const cells = buildMonthCells(year, month, min, max);
              return (
                <section className="fs-date-filter__month" key={`${year}-${month}`}>
                  <div className="fs-date-filter__month-head">
                    <strong>{formatMonth(year, month)}</strong>
                  </div>

                  <div className="fs-date-filter__weekdays">
                    {WEEKDAYS.map(day => <span key={day}>{day}</span>)}
                  </div>

                  <div className="fs-date-filter__grid">
                    {cells.map(cell => {
                      if (cell.empty) return <span key={cell.id} />;
                      const isEdge = cell.key === start || cell.key === end;
                      const inRange = start && end && cell.key > start && cell.key < end;
                      return (
                        <button
                          key={cell.id}
                          type="button"
                          disabled={cell.outside}
                          className={`fs-date-filter__day ${inRange ? 'in-range' : ''} ${isEdge ? 'is-selected' : ''}`}
                          aria-pressed={isEdge}
                          onClick={() => pick(cell.key)}
                        >
                          {cell.day}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          <div className="fs-date-filter__footer">
            <button type="button" className="fs-date-filter__all" onClick={reset}>
              Semua tanggal
            </button>
            <button type="button" className="fs-date-filter__done" onClick={() => setOpenField(null)}>
              Selesai
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
