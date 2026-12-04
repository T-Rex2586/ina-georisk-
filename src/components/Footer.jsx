import React from 'react';
import { Link } from 'react-router-dom';
import { Flame } from 'lucide-react';

export default function Footer() {
  return (
    <footer className="fs-footer">
      <div className="fs-container fs-footer__grid">
        <div className="fs-footer__brand">
          <Link to="/" className="fs-brand">
            <span className="fs-brand__mark">
              <Flame size={18} strokeWidth={2.2} />
            </span>
            <span className="fs-brand__text">
              Fire<span>Sense</span>
            </span>
          </Link>
          <p>
            Platform pemantauan lingkungan dan risiko kebakaran hutan dan lahan Indonesia.
            Data disajikan apa adanya, termasuk saat data belum tersedia.
          </p>
          <span className="fs-footer__badge">Data dari Azure Gold</span>
        </div>

        <div className="fs-footer__col">
          <h4>Jelajahi</h4>
          <Link to="/">Beranda</Link>
          <Link to="/peta">Peta risiko</Link>
          <Link to="/risiko">Prediksi risiko</Link>
        </div>

        <div className="fs-footer__col">
          <h4>Sumber data</h4>
          <span>Azure Gold (utama)</span>
          <span>NASA FIRMS</span>
          <span>Open-Meteo</span>
          <span>MAGMA / PVMBG</span>
          <span>Data wilayah: BPS 2012</span>
        </div>
      </div>

      <div className="fs-container fs-footer__bottom">
        <span>© 2026 FireSense · Proyek Tugas Akhir</span>
        <span>Bukan pengganti peringatan resmi BMKG, PVMBG, atau BPBD.</span>
      </div>
    </footer>
  );
}
