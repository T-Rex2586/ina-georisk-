import React from 'react';
import { Link } from 'react-router-dom';
import {
  Flame,
  Database,
  Layers,
  ShieldAlert,
  ArrowRight,
  Code2,
  MapPinned,
  TriangleAlert
} from 'lucide-react';

export default function AboutPage() {
  return (
    <div className="fs-page fs-about-page">
      <div className="fs-container">
        <header className="fs-page-head">
          <div>
            <span className="fs-eyebrow">TENTANG FIRESENSE</span>
            <h1>Memahami kondisi, bukan menebak.</h1>
            <p>
              FireSense adalah platform pemantauan lingkungan yang menyatukan titik panas
              satelit, kualitas udara, cuaca, dan status gunung api ke dalam satu pembacaan.
            </p>
          </div>
          <Link to="/peta" className="fs-btn">
            Buka Peta <ArrowRight size={15} />
          </Link>
        </header>

        <section className="fs-about-grid">
          <article>
            <span className="fs-icon-box"><Flame size={20} /></span>
            <h2>Masalah</h2>
            <p>
              Data hotspot, kualitas udara, status gunung api, dan cuaca berasal dari sumber
              berbeda dengan format berbeda. Tanpa penyatuan, masyarakat harus membuka banyak
              layanan untuk memahami satu kondisi.
            </p>
          </article>
          <article>
            <span className="fs-icon-box"><MapPinned size={20} /></span>
            <h2>Pendekatan</h2>
            <p>
              FireSense menempatkan data pada peta, menyediakan ringkasan wilayah, dan
              menampilkan sumber serta waktu pembaruan. Data yang belum tersedia ditandai
              secara eksplisit.
            </p>
          </article>
          <article>
            <span className="fs-icon-box"><Layers size={20} /></span>
            <h2>Data & teknologi</h2>
            <p>
              React, Vite, Leaflet, dan Chart.js di sisi antarmuka. Data monitoring dibaca dari
              Azure Gold (ADLS Gen2) melalui Azure Functions — diolah dari NASA FIRMS,
              Open-Meteo, dan MAGMA/PVMBG.
            </p>
          </article>
          <article>
            <span className="fs-icon-box"><Code2 size={20} /></span>
            <h2>Batasan saat ini</h2>
            <p>
              Gunung, cuaca, AQI, dan hotspot mengikuti data Azure Gold (strict, tanpa data
              cadangan). Prakiraan 7 hari tidak tersedia di Gold. Model prediksi ML belum memiliki
              endpoint inference.
            </p>
          </article>
        </section>

        <section className="fs-about-section">
          <div className="fs-about-section__head">
            <span className="fs-eyebrow">SUMBER DATA</span>
            <h2>Apa yang benar-benar terhubung.</h2>
          </div>
          <div className="fs-about-sources">
            <div><Database size={18} /><h3>Azure Gold</h3><p>Sumber data monitoring utama (read-only) melalui Azure Functions.</p></div>
            <div><Database size={18} /><h3>NASA FIRMS</h3><p>Titik panas dan Fire Radiative Power dari satelit MODIS/VIIRS.</p></div>
            <div><Database size={18} /><h3>Open-Meteo</h3><p>Kualitas udara (AQI, PM2.5, PM10) serta cuaca dan angin.</p></div>
            <div><Database size={18} /><h3>MAGMA / PVMBG</h3><p>Status aktivitas gunung api dan informasi vulkanik.</p></div>
          </div>
          <p className="fs-data-note">
            BMKG belum terintegrasi. Data wilayah administratif memakai dataset 2012.
            Prediksi risiko belum tersedia.
          </p>
        </section>

        <section className="fs-about-section">
          <div className="fs-about-section__head">
            <span className="fs-eyebrow">CARA KERJA</span>
            <h2>Alur yang bisa diperiksa.</h2>
          </div>
          <div className="fs-about-steps">
            <div><b>01</b><h3>Pengumpulan</h3><p>Data publik diambil melalui layanan yang tersedia di browser.</p></div>
            <div><b>02</b><h3>Penyajian</h3><p>Data dipetakan, diringkas, dan diberi label sumber serta status.</p></div>
            <div><b>03</b><h3>Pembacaan</h3><p>Pengguna melihat peta, tabel, dan ringkasan wilayah.</p></div>
            <div className="is-planned"><b>04</b><h3>Prediksi</h3><p>Model risiko dan endpoint inference belum terhubung.</p></div>
          </div>
        </section>

        <section className="fs-about-note">
          <TriangleAlert size={20} />
          <div>
            <h3>Bukan pengganti peringatan resmi</h3>
            <p>
              FireSense adalah proyek tugas akhir dan alat bantu pemahaman kondisi lingkungan.
              Selalu ikuti arahan BMKG, PVMBG, BPBD, dan instansi berwenang.
            </p>
          </div>
        </section>

        <section className="fs-about-section">
          <div className="fs-about-section__head">
            <span className="fs-eyebrow">PROYEK</span>
            <h2>Konteks pengembangan.</h2>
          </div>
          <div className="fs-about-project">
            <div><span>Nama</span><b>FireSense</b></div>
            <div><span>Fokus</span><b>Pemantauan lingkungan & risiko karhutla</b></div>
            <div><span>Status</span><b>Prototipe / pengembangan</b></div>
            <div><span>Data</span><b>Azure Gold (read-only)</b></div>
          </div>
          <div className="fs-about-links">
            <Link to="/peta">Peta risiko <ArrowRight size={13} /></Link>
            <Link to="/risiko">Prediksi risiko <ArrowRight size={13} /></Link>
            <Link to="/wilayah">Data wilayah <ArrowRight size={13} /></Link>
          </div>
        </section>

        <div className="fs-about-disclaimer">
          <ShieldAlert size={18} />
          <p>
            Tidak ada klaim akurasi model, luas terbakar, atau tingkat risiko prediksi di
            halaman ini karena datanya belum tersedia.
          </p>
        </div>
      </div>
    </div>
  );
}
