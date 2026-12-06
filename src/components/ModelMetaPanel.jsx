import React, { useEffect, useState } from 'react';
import { Boxes, CircleDot } from 'lucide-react';
import { fetchModelMeta, mlopsEnabled } from '../services/riskService';

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

function formatMetric(value) {
  if (!Number.isFinite(value)) return '—';
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(value < 1 ? 3 : 2);
}

const RUN_STATUS = {
  succeeded: 'Berhasil',
  success: 'Berhasil',
  completed: 'Berhasil',
  running: 'Berjalan',
  inprogress: 'Berjalan',
  queued: 'Menunggu',
  failed: 'Gagal',
  canceled: 'Dibatalkan',
  cancelled: 'Dibatalkan'
};

function formatRunStatus(value) {
  if (!value) return '—';
  return RUN_STATUS[String(value).toLowerCase()] || String(value);
}

/**
 * Panel "Model & pipeline" untuk dashboard pemerintah.
 * Satu-satunya tempat yang menampilkan status "belum aktif" secara eksplisit.
 */
export default function ModelMetaPanel() {
  const [state, setState] = useState({
    status: mlopsEnabled ? 'loading' : 'off',
    meta: null
  });

  useEffect(() => {
    if (!mlopsEnabled) {
      setState({ status: 'off', meta: null });
      return undefined;
    }

    let active = true;
    fetchModelMeta().then(meta => {
      if (!active) return;
      setState({ status: meta ? 'ready' : 'empty', meta });
    });

    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="fs-dash-panel fs-dash-panel--wide fs-dash-model">
      <div className="fs-dash-panel__head">
        <div>
          <span className="fs-eyebrow">MLOPS</span>
          <h2>Model & pipeline</h2>
        </div>
        {state.status === 'ready' && (
          <span className="fs-dash-model__version">v{state.meta.version}</span>
        )}
      </div>

      {state.status === 'ready' ? (
        <>
          <div className="fs-dash-model__grid">
            <div>
              <span>Dilatih</span>
              <b>{formatDate(state.meta.trainedAt)}</b>
            </div>
            <div>
              <span>Baris latih</span>
              <b>
                {state.meta.trainRows === null
                  ? '—'
                  : new Intl.NumberFormat('id-ID').format(state.meta.trainRows)}
              </b>
            </div>
            <div>
              <span>Run terakhir</span>
              <b>{formatRunStatus(state.meta.lastRun?.status)}</b>
            </div>
            <div>
              <span>Waktu run</span>
              <b>{formatDate(state.meta.lastRun?.at)}</b>
            </div>
          </div>

          {state.meta.metrics.length > 0 && (
            <div className="fs-dash-model__metrics">
              {state.meta.metrics.map(metric => (
                <span key={metric.key}>
                  <em>{metric.label}</em>
                  <b>{formatMetric(metric.value)}</b>
                </span>
              ))}
            </div>
          )}

          {state.meta.features.length > 0 && (
            <div className="fs-dash-model__features">
              <span className="fs-dash-model__label">Fitur</span>
              <div>
                {state.meta.features.map(feature => (
                  <code key={feature}>{feature}</code>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="fs-dash-model__empty">
          <div>
            <CircleDot size={14} />
            <span>
              {state.status === 'off'
                ? 'Slot MLOps belum diaktifkan.'
                : state.status === 'loading'
                  ? 'Memeriksa endpoint model…'
                  : 'Endpoint /api/model/meta belum tersedia.'}
            </span>
          </div>
          <p>
            Panel ini sudah siap menerima metadata dari pipeline. Yang dibutuhkan:
            versi model, tanggal latih, metrik, daftar fitur, dan status run terakhir.
          </p>
          <Boxes size={28} />
        </div>
      )}
    </section>
  );
}
