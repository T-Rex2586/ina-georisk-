import React from 'react';

const ITEMS = [
  {
    title: 'Skor Risiko Komposit (0–100)',
    body: 'Gabungan tertimbang risiko kebakaran dan risiko kualitas udara. Contoh: skor 58 = Tinggi. Menentukan tingkat Rendah/Sedang/Tinggi.'
  },
  {
    title: 'Risiko Kebakaran (0–100)',
    body: 'Risiko dari jumlah titik panas radius 50 km, FRP, hari kering, kelembapan rendah, suhu, angin, dan burned scar.'
  },
  {
    title: 'Risiko Kualitas Udara (0–100)',
    body: 'Risiko dari PM2.5 maksimum, rata-rata PM2.5 3 hari, dan AQI maksimum.'
  },
  {
    title: 'Titik Panas (hotspot)',
    body: 'Jumlah titik panas dalam radius 50 km. Ini salah satu input risiko kebakaran, bukan skor risiko itu sendiri.'
  },
  {
    title: 'FRP (MW)',
    body: 'Fire Radiative Power: intensitas energi panas yang dilepas titik panas/kebakaran.'
  },
  {
    title: 'AQI',
    body: 'Air Quality Index. Kategori: Baik, Sedang, Tidak Sehat (Sensitif), Tidak Sehat.'
  },
  {
    title: 'Tingkat Risiko',
    body: 'Dari data Gold: Rendah < 25, Sedang 25–50, Tinggi > 50 (ambang pasti mengikuti pipeline Gold).'
  }
];

export default function MetricGlossary() {
  return (
    <details className="fs-gold-glossary">
      <summary>Apa itu skor risiko, titik panas, dan FRP?</summary>
      <div className="fs-gold-glossary__grid">
        {ITEMS.map((item) => (
          <div key={item.title}>
            <strong>{item.title}</strong>
            <p>{item.body}</p>
          </div>
        ))}
      </div>
    </details>
  );
}
