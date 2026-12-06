const fs = require('fs');
const path = require('path');

// Data Gold hotspot tidak menyimpan atribut provinsi. Geometri provinsi di
// bawah dipakai untuk memetakan koordinat hotspot ke provinsi yang dipakai UI.
// Nama provinsi mengikuti 38 provinsi (termasuk pemekaran Papua).
const NAME_ALIASES = {
  'DI Yogyakarta': 'Di Yogyakarta',
  'DKI Jakarta': 'Dki Jakarta'
};

function displayName(raw) {
  const name = String(raw || '').trim();
  return NAME_ALIASES[name] || name;
}

function outerRings(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') {
    return geometry.coordinates.length ? [geometry.coordinates[0]] : [];
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates
      .filter(polygon => Array.isArray(polygon) && polygon.length > 0)
      .map(polygon => polygon[0]);
  }
  return [];
}

function loadProvinces() {
  try {
    const file = path.join(__dirname, 'data', 'provinces.geojson');
    const geojson = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (geojson.features || [])
      .map(feature => {
        const rings = outerRings(feature.geometry).filter(ring => ring.length > 2);
        if (rings.length === 0) return null;

        let minLon = Infinity;
        let minLat = Infinity;
        let maxLon = -Infinity;
        let maxLat = -Infinity;
        for (const ring of rings) {
          for (const [lon, lat] of ring) {
            if (lon < minLon) minLon = lon;
            if (lat < minLat) minLat = lat;
            if (lon > maxLon) maxLon = lon;
            if (lat > maxLat) maxLat = lat;
          }
        }

        return {
          name: displayName(feature.properties && feature.properties.province),
          rings,
          bbox: [minLon, minLat, maxLon, maxLat]
        };
      })
      .filter(Boolean);
  } catch (err) {
    console.warn(`Gagal memuat geometri provinsi: ${err.message}`);
    return [];
  }
}

const PROVINCES = loadProvinces();
const pointCache = new Map();

function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (
      (yi > lat) !== (yj > lat) &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function provinceForPoint(lat, lon) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const key = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
  if (pointCache.has(key)) return pointCache.get(key);

  let result = null;
  for (const province of PROVINCES) {
    const [minLon, minLat, maxLon, maxLat] = province.bbox;
    if (longitude < minLon || longitude > maxLon || latitude < minLat || latitude > maxLat) {
      continue;
    }
    if (province.rings.some(ring => inRing(longitude, latitude, ring))) {
      result = province.name;
      break;
    }
  }

  pointCache.set(key, result);
  return result;
}

module.exports = {
  provinceForPoint,
  provinceCount: PROVINCES.length
};
