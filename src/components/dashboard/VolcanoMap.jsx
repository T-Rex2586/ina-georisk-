import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CHART_THEME, VOLCANO_LEVEL_COLORS } from './chartTheme';

function colorForLevel(levelRank) {
  return VOLCANO_LEVEL_COLORS[levelRank] || CHART_THEME.teal;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function VolcanoMap({ items = [] }) {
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

    items.forEach((item) => {
      if (
        !Number.isFinite(Number(item.latitude)) ||
        !Number.isFinite(Number(item.longitude))
      ) {
        return;
      }
      const color = colorForLevel(item.levelRank);
      const marker = L.circleMarker(
        [Number(item.latitude), Number(item.longitude)],
        {
          radius: item.isHighAlert ? 10 : 8,
          color,
          weight: 1,
          fillColor: color,
          fillOpacity: 0.8
        }
      );

      marker.bindPopup(
        `<div class="fs-gold-map-popup">
          <strong>${escapeHtml(item.volcanoName)}</strong>
          <span>${escapeHtml(item.province)}</span>
          <span>${escapeHtml(item.activityLevel)}</span>
          <span>Diperbarui ${escapeHtml(item.scrapedDate || item.scrapedAtUtc || '—')}</span>
          ${
            item.detailUrl
              ? `<a href="${escapeHtml(item.detailUrl)}" target="_blank" rel="noreferrer">Buka laporan</a>`
              : ''
          }
        </div>`
      );

      marker.addTo(map);
    });

    leafletRef.current = map;

    return () => {
      if (leafletRef.current) {
        leafletRef.current.remove();
        leafletRef.current = null;
      }
    };
  }, [items]);

  if (!items.length) {
    return <p className="fs-gold-empty">Belum ada data gunung api untuk peta.</p>;
  }

  return (
    <div className="fs-gold-map-wrap">
      <div ref={mapRef} className="fs-gold-map" />
      <div className="fs-gold-map-legend">
        {Object.entries(VOLCANO_LEVEL_COLORS).map(([rank, color]) => (
          <span key={rank}>
            <i style={{ background: color }} />
            Level {rank}
          </span>
        ))}
      </div>
    </div>
  );
}
