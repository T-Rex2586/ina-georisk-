import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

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

/**
 * Pemilih rentang tanggal: Mulai dan Selesai terpisah, satu kalender.
 * Tidak ada penanda jumlah titik dan tidak ada tanggal yang dimatikan —
 * backend sudah bebas melayani rentang berapa pun.
 */
export default function DateRangePicker({ start, end, min, max, onChange }) {
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const [openField, setOpenField] = useState(null); // 'start' | 'end' | null
  const [cursor, setCursor] = useState(() => {
    const base = start || max || min;
    const date = base ? parseKey(base) : new Date();
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
  });

  const open = openField !== null;

  useEffect(() => {
    if (!openField) return;
    const value = openField === 'start' ? start : end;
    if (!value) return;
    const date = parseKey(value);
    if (Number.isNaN(date.getTime())) return;
    setCursor({ year: date.getUTCFullYear(), month: date.getUTCMonth() });
  }, [openField, start, end]);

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

  const cells = useMemo(() => {
    const first = new Date(Date.UTC(cursor.year, cursor.month, 1));
    const daysInMonth = new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate();
    const offset = (first.getUTCDay() + 6) % 7;
    const result = Array.from({ length: offset }, (_, index) => ({ empty: true, id: `lead-${index}` }));

    for (let day = 1; day <= daysInMonth; day += 1) {
      const key = toKey(new Date(Date.UTC(cursor.year, cursor.month, day)));
      // Hanya tanggal di dalam rentang data Azure yang boleh dipilih.
      const outside = (min && key < min) || (max && key > max);
      result.push({ empty: false, id: key, key, day, outside });
    }
    return result;
  }, [cursor, min, max]);

  const monthIndex = (year, month) => year * 12 + month;
  const cursorIndex = monthIndex(cursor.year, cursor.month);
  const minIndex = min ? monthIndex(parseKey(min).getUTCFullYear(), parseKey(min).getUTCMonth()) : -Infinity;
  const maxIndex = max ? monthIndex(parseKey(max).getUTCFullYear(), parseKey(max).getUTCMonth()) : Infinity;
  const canGoPrev = cursorIndex > minIndex;
  const canGoNext = cursorIndex < maxIndex;

  const shift = delta => {
    setCursor(current => {
      const date = new Date(Date.UTC(current.year, current.month + delta, 1));
      return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
    });
  };

  const pick = key => {
    if (openField === 'start') {
      onChange({ start: key, end: end && key > end ? key : end });
    } else {
      onChange({ start: start && key < start ? key : start, end: key });
    }
    setOpenField(null);
  };

  const reset = () => {
    onChange({ start: min, end: max });
    setOpenField(null);
  };

  return (
    <div className="fs-date-filter" ref={rootRef}>
      <div className="fs-date-filter__fields">
        <button
          type="button"
          className={`fs-date-filter__trigger ${openField === 'start' ? 'is-open' : ''}`}
          onClick={() => setOpenField(current => (current === 'start' ? null : 'start'))}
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
          onClick={() => setOpenField(current => (current === 'end' ? null : 'end'))}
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
        <div className="fs-date-filter__panel" ref={panelRef}>
          <div className="fs-date-filter__nav">
            <button
              type="button"
              onClick={() => shift(-1)}
              disabled={!canGoPrev}
              aria-label="Bulan sebelumnya"
            >
              <ChevronLeft size={14} />
            </button>
            <strong>{formatMonth(cursor.year, cursor.month)}</strong>
            <button
              type="button"
              onClick={() => shift(1)}
              disabled={!canGoNext}
              aria-label="Bulan berikutnya"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          <p className="fs-date-filter__mode">
            Pilih tanggal <b>{openField === 'start' ? 'mulai' : 'selesai'}</b>
          </p>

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

          <button type="button" className="fs-date-filter__all" onClick={reset}>
            Tampilkan semua tanggal
          </button>

          {min && max && (
            <p className="fs-date-filter__range">
              Data tersedia {formatShort(min)} – {formatShort(max)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
