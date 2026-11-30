import React from 'react';
import { Link } from 'react-router-dom';
import {
  BrainCircuit,
  CircleDashed,
  Database,
  GitBranch,
  ArrowRight,
  ShieldAlert
} from 'lucide-react';

export default function PredictionPage() {
  return (
    <div className="fs-page fs-prediction-page">
      <div className="fs-container">
        <header className="fs-page-head">
          <div>
            <span className="fs-eyebrow">PREDIKSI RISIKO</span>
            <h1>Prediksi belum terhubung.</h1>
            <p>
              FireSense tidak menampilkan skor atau peta risiko prediksi sampai model,
              dataset fitur, dan endpoint inference benar-benar tersedia.
            </p>
          </div>
          <span className="fs-data-tag is-demo">Belum aktif</span>
        </header>

        <section className="fs-prediction-empty">
          <div className="fs-prediction-empty__icon"><BrainCircuit size={30} /></div>
          <div>
            <h2>Tidak ada hasil prediksi untuk ditampilkan.</h2>
            <p>
              Halaman ini sengaja kosong. Menampilkan angka prediksi tanpa model hanya akan
              menyesatkan pengguna dan merusak kredibilitas platform.
            </p>
            <Link to="/tentang" className="fs-text-link">
              Baca metodologi dan keterbatasan <ArrowRight size={14} />
            </Link>
          </div>
        </section>

        <div className="fs-prediction-grid">
          <article>
            <span className="fs-icon-box"><CircleDashed size={19} /></span>
            <h3>Tingkat risiko per wilayah</h3>
            <p>Klasifikasi risiko akan ditampilkan per provinsi atau kabupaten setelah model tersedia.</p>
            <span className="fs-soon">Menunggu model</span>
          </article>
          <article>
            <span className="fs-icon-box"><Database size={19} /></span>
            <h3>Faktor lingkungan</h3>
            <p>Hotspot, curah hujan, kelembapan, angin, dan tutupan lahan akan menjadi fitur model.</p>
            <span className="fs-soon">Menunggu dataset</span>
          </article>
          <article>
            <span className="fs-icon-box"><GitBranch size={19} /></span>
            <h3>Tren historis</h3>
            <p>Riwayat risiko dan perbandingan antarperiode memerlukan data prediksi yang konsisten.</p>
            <span className="fs-soon">Menunggu riwayat</span>
          </article>
        </div>

        <section className="fs-status-table">
          <h2>Status integrasi</h2>
          <div className="fs-status-rows">
            <div><span>Data observasi</span><b className="is-on">Tersedia</b></div>
            <div><span>Dataset fitur Gold</span><b className="is-off">Belum terhubung</b></div>
            <div><span>Model machine learning</span><b className="is-off">Belum tersedia</b></div>
            <div><span>Endpoint inference</span><b className="is-off">Belum tersedia</b></div>
            <div><span>Riwayat prediksi</span><b className="is-off">Belum tersedia</b></div>
          </div>
        </section>

        <div className="fs-prediction-disclaimer">
          <ShieldAlert size={18} />
          <p>
            Hasil prediksi, bila nanti tersedia, adalah informasi pendukung kewaspadaan —
            bukan kepastian terjadinya kebakaran. Selalu ikuti peringatan resmi BMKG, PVMBG, dan BPBD.
          </p>
        </div>
      </div>
    </div>
  );
}
