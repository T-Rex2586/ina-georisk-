import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { CHART_THEME, RISK_LEVEL_COLORS } from './chartTheme';

const RISK_COLORS = RISK_LEVEL_COLORS;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function ProvinceMap({ rows = [], onSelectProvince }) {
  const mapRef = useRef(null);
  const leafletRef = useRef(null);

  useEffect(() => {
    if (!mapRef.current) return;
    if (leafletRef.current) {
      leafletRef.current.remove();
      leafletRef.current = null;
    }

    const map = L.map(mapRef.current, {
      center: [-2.5, 118],
      zoom: 5,
      scrollWheelZoom: true
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19
    }).addTo(map);

    rows.forEach((row) => {
      if (!Number.isFinite(Number(row.latitude)) || !Number.isFinite(Number(row.longitude))) {
        return;
      }
      const color = RISK_COLORS[row.riskLevel] || CHART_THEME.teal;
      const radius = 8 + Math.min(8, (Number(row.compositeRiskScore) || 0) / 12);
      const marker = L.circleMarker([Number(row.latitude), Number(row.longitude)], {
        radius,
        color,
        weight: 1,
        fillColor: color,
        fillOpacity: 0.75
      });

      marker.bindPopup(
        `<div class="fs-gold-map-popup">
          <strong>${escapeHtml(row.province)}</strong>
          <span>Risiko: ${escapeHtml(row.riskLevel)} (${row.compositeRiskScore ?? '—'})</span>
          <span>Fire ${row.fireRiskScore ?? '—'} · Air ${row.airQualityRiskScore ?? '—'}</span>
          <span>PM2.5 max ${row.pm25Max ?? '—'} · AQI max ${row.usAqiMax ?? '—'}</span>
          <span>Hotspot 50 km ${row.hotspotCount50km ?? '—'} · FRP ${row.frpSum50km ?? '—'}</span>
        </div>`
      );

      marker.on('click', () => {
        if (onSelectProvince) onSelectProvince(row.province);
      });

      marker.addTo(map);
    });

    leafletRef.current = map;

    return () => {
      if (leafletRef.current) {
        leafletRef.current.remove();
        leafletRef.current = null;
      }
    };
  }, [rows, onSelectProvince]);

  if (!rows.length) {
    return <p className="fs-gold-empty">Belum ada data provinsi untuk peta.</p>;
  }

  return (
    <div className="fs-gold-map-wrap">
      <div ref={mapRef} className="fs-gold-map" />
      <div className="fs-gold-map-legend">
        {Object.entries(RISK_COLORS).map(([label, color]) => (
          <span key={label}>
            <i style={{ background: color }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
