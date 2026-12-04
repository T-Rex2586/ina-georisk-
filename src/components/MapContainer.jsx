import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CONFIG } from '../config/constants';
import { WindParticleEngine } from './WindParticleCanvas';
import { ThermalHeatEngine } from './ThermalCanvasOverlay';

// Semua gunung api memakai bentuk yang sama (segitiga); hanya warna yang
// membedakan status.
const VOLCANO_TRIANGLE_SIZE = 15;

function volcanoShapeSvg(color) {
  const box = VOLCANO_TRIANGLE_SIZE + 8;
  const center = box / 2;
  const radius = VOLCANO_TRIANGLE_SIZE / 2;
  const body = `<polygon points="${center},${center - radius} ${center + radius},${center + radius} ${center - radius},${center + radius}" fill="${color}" stroke="#08120d" stroke-width="2" stroke-linejoin="round"/>`;
  return `<svg width="${box}" height="${box}" viewBox="0 0 ${box} ${box}">${body}</svg>`;
}

const POLLUTANT_KEY_BY_LABEL = {
  'PM2.5': 'pm2_5',
  PM10: 'pm10',
  SO2: 'so2',
  CO: 'co',
  O3: 'o3',
  NO2: 'no2'
};

export default function MapContainer({
  volcanoes = [],
  airQuality = [],
  hotspots = [],
  windStations = [],
  weatherStations = [],
  layers = {},
  baseMap = 'satellite',
  flyToCoord = null,
  onSelectItem = () => {},
  onCursorMove = () => {},
  windService = null,
  fitIndonesia = false,
  mapPaddingLeft = 0,
  enableThermal = false,
  externalDetail = false,
  provinceGeoJSON = null,
  onSelectProvince = () => {}
}) {
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const windCanvasRef = useRef(null);
  const thermalCanvasRef = useRef(null);

  const windEngineRef = useRef(null);
  const thermalEngineRef = useRef(null);

  const baseLayersRef = useRef({});
  const labelLayersRef = useRef({});
  const provinceLayerRef = useRef(null);
  const layerGroupsRef = useRef({
    hotspots: null,
    volcanoes: null,
    airQuality: null,
    windVectors: null,
    clouds: null,
    so2: null,
    weather: null
  });

  // 1. Inisialisasi Peta Leaflet & Mesin Canvas
  useEffect(() => {
    if (mapInstanceRef.current || !mapRef.current) return;

    const defaultCfg = CONFIG.MAP_DEFAULT;
    const map = L.map(mapRef.current, {
      center: [-2.8, 118.0],
      zoom: 5.7,
      minZoom: 4,
      maxZoom: 18,
      zoomControl: false
    });

    L.control.zoom({ position: 'topleft' }).addTo(map);

    // Pane khusus supaya titik panas tidak tertutup badge cuaca/AQI.
    if (!map.getPane('hotspotPane')) {
      const hotspotPane = map.createPane('hotspotPane');
      hotspotPane.style.zIndex = '650';
    }

    // Tile Layers
    const satelliteTile = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri World Imagery, Earthstar Geographics',
      maxZoom: 19
    });

    const darkTile = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
      maxZoom: 16
    });

    const lightTile = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
      maxZoom: 16
    });

    const topoTile = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenTopoMap',
      maxZoom: 17
    });

    const placeLabels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri',
      maxZoom: 19,
      pane: 'overlayPane'
    });

    const darkLabels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri',
      maxZoom: 16,
      pane: 'overlayPane'
    });

    satelliteTile.addTo(map);
    placeLabels.addTo(map);
    baseLayersRef.current = {
      satellite: satelliteTile,
      light: lightTile,
      dark: darkTile,
      topo: topoTile
    };
    labelLayersRef.current = {
      satellite: placeLabels,
      light: placeLabels,
      dark: darkLabels,
      topo: null
    };

    // Layer Groups
    layerGroupsRef.current.hotspots = L.layerGroup().addTo(map);
    layerGroupsRef.current.volcanoes = L.layerGroup().addTo(map);
    layerGroupsRef.current.airQuality = L.layerGroup().addTo(map);
    layerGroupsRef.current.windVectors = L.layerGroup().addTo(map);
    layerGroupsRef.current.clouds = L.layerGroup().addTo(map);
    layerGroupsRef.current.so2 = L.layerGroup().addTo(map);
    layerGroupsRef.current.weather = L.layerGroup().addTo(map);

    map.setMaxBounds([
      [-16.0, 90.0],
      [12.0, 145.0]
    ]);

    // Pastikan seluruh Indonesia masuk area peta yang terlihat.
    if (fitIndonesia || window.innerWidth < 900) {
      const wide = window.innerWidth >= 900;
      const leftPadding = wide ? mapPaddingLeft : 0;
      map.fitBounds([[-11, 95], [6, 141]], {
        paddingTopLeft: [leftPadding + 24, 24],
        paddingBottomRight: [24, 24]
      });
    }

    // Live Cursor Tracker
    map.on('mousemove', (e) => {
      onCursorMove({ lat: e.latlng.lat, lon: e.latlng.lng });
    });

    mapInstanceRef.current = map;

    // Inisialisasi Thermal Canvas Engine
    if (thermalCanvasRef.current && enableThermal) {
      thermalEngineRef.current = new ThermalHeatEngine(thermalCanvasRef.current, map);
      map.on('move', () => thermalEngineRef.current && thermalEngineRef.current.resize());
      map.on('zoom', () => thermalEngineRef.current && thermalEngineRef.current.resize());
      map.on('resize', () => thermalEngineRef.current && thermalEngineRef.current.resize());
    }

    // Inisialisasi Wind Particle Engine
    if (windCanvasRef.current && windService) {
      windEngineRef.current = new WindParticleEngine(
        windCanvasRef.current,
        map,
        (lat, lon) => windService.getWindAtLocation(lat, lon)
      );

      map.on('move', () => windEngineRef.current && windEngineRef.current.resizeCanvas());
      map.on('zoom', () => windEngineRef.current && windEngineRef.current.resizeCanvas());
      map.on('resize', () => windEngineRef.current && windEngineRef.current.resizeCanvas());

      windEngineRef.current.start();
    }

    const handleResize = () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize();
      }
    };
    window.addEventListener('resize', handleResize);
    const t1 = setTimeout(handleResize, 150);
    const t2 = setTimeout(() => {
      handleResize();
      if (fitIndonesia) {
        const wide = window.innerWidth >= 900;
        if (wide && mapPaddingLeft > 0) {
          map.setView([-2.6, 122], 5, { animate: false });
        } else {
          map.fitBounds([[-11, 95], [6, 141]], {
            paddingTopLeft: [24, 24],
            paddingBottomRight: [24, 24],
            animate: false
          });
        }
      }
    }, 600);

    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(t1);
      clearTimeout(t2);
      if (windEngineRef.current) windEngineRef.current.stop();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // 2. Switch Basemap
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    Object.values(baseLayersRef.current).forEach(tile => {
      if (map.hasLayer(tile)) map.removeLayer(tile);
    });
    Object.values(labelLayersRef.current).forEach(tile => {
      if (tile && map.hasLayer(tile)) map.removeLayer(tile);
    });

    const activeTile = baseLayersRef.current[baseMap] || baseLayersRef.current.satellite;
    map.addLayer(activeTile);

    const activeLabels = labelLayersRef.current[baseMap];
    if (activeLabels) map.addLayer(activeLabels);
  }, [baseMap]);

  // 2b. Province boundaries (clickable)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (provinceLayerRef.current) {
      map.removeLayer(provinceLayerRef.current);
      provinceLayerRef.current = null;
    }

    if (!provinceGeoJSON) return;

    const layer = L.geoJSON(provinceGeoJSON, {
      style: {
        color: '#e07a3f',
        weight: 1,
        opacity: 0.55,
        fillColor: '#e07a3f',
        fillOpacity: 0.04
      },
      onEachFeature: (feature, featureLayer) => {
        featureLayer.on('click', () => {
          onSelectProvince(feature.properties?.province || feature.properties?.Propinsi || '');
        });
        featureLayer.on('mouseover', () => {
          featureLayer.setStyle({ weight: 2, opacity: 0.9, fillOpacity: 0.12 });
        });
        featureLayer.on('mouseout', () => {
          featureLayer.setStyle({ weight: 1, opacity: 0.55, fillOpacity: 0.04 });
        });
      }
    }).addTo(map);

    provinceLayerRef.current = layer;

    return () => {
      if (map.hasLayer(layer)) map.removeLayer(layer);
      provinceLayerRef.current = null;
    };
  }, [provinceGeoJSON]);

  useEffect(() => {
    if (!enableThermal || !thermalEngineRef.current) return;
    thermalEngineRef.current.setVisible(Boolean(layers.hotspots));
    thermalEngineRef.current.setHotspots(hotspots);
  }, [hotspots, layers.hotspots, enableThermal]);

  // 3b. Hotspot points (crisp markers on top of the thermal glow)
  useEffect(() => {
    const group = layerGroupsRef.current.hotspots;
    if (!group) return;
    group.clearLayers();
    if (!layers.hotspots) return;

    hotspots.forEach(hotspot => {
      if (!hotspot || hotspot.lat === undefined || hotspot.lon === undefined) return;
      const high = hotspot.frp >= 50;

      // Halo lembut menambah kontras di atas basemap satelit yang ramai.
      const halo = L.circleMarker([hotspot.lat, hotspot.lon], {
        radius: high ? 9.5 : 7.5,
        stroke: false,
        fillColor: high ? '#ff4a24' : '#ff7a2f',
        fillOpacity: high ? 0.24 : 0.16,
        interactive: false,
        pane: 'hotspotPane'
      });

      const marker = L.circleMarker([hotspot.lat, hotspot.lon], {
        radius: high ? 5.6 : 4.2,
        color: '#fff7ed',
        weight: 1.2,
        opacity: 0.95,
        fillColor: high ? '#ff3b1f' : '#ff7a2f',
        fillOpacity: 0.95,
        pane: 'hotspotPane'
      });
      marker.bindTooltip(
        `FRP ${hotspot.frp} MW · ${hotspot.sensor || 'VIIRS'}${hotspot.province ? ` · ${hotspot.province}` : ''}`,
        { sticky: true }
      );
      group.addLayer(halo);
      group.addLayer(marker);
    });
  }, [hotspots, layers.hotspots]);

  // 4. Toggle Wind Particles Engine
  useEffect(() => {
    if (!windEngineRef.current) return;
    if (layers.windVectors) {
      windEngineRef.current.start();
    } else {
      windEngineRef.current.stop();
    }
  }, [layers.windVectors]);

  // 5. Render Gunung Api & Vektor Arah Abu Vulkanik
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const vGroup = layerGroupsRef.current.volcanoes;
    if (!vGroup) return;

    vGroup.clearLayers();

    if (!layers.volcanoes) return;

    volcanoes.forEach(v => {
      if (!Number.isFinite(v.lat) || !Number.isFinite(v.lon)) return;
      const levelInfo = CONFIG.VOLCANO_LEVELS[v.level] || CONFIG.VOLCANO_LEVELS[1];
      const localWind = windService ? windService.getWindAtLocation(v.lat, v.lon) : { directionDeg: 220, speedKmH: 12 };
      const ashDirDeg = Number.isFinite(v.currentAshDirectionDeg) ? v.currentAshDirectionDeg : localWind.directionDeg;

      // Arah sebaran abu hanya relevan untuk gunung di atas Normal.
      const showAshArm = v.level >= 2;
      const markerHtml = `
        <div class="psn-volcano-marker">
          ${showAshArm ? `
            <div class="psn-volcano-barb" style="transform: rotate(${ashDirDeg}deg);">
              <span class="barb-stem" style="background: linear-gradient(to top, ${levelInfo.color}, transparent);"></span>
              <span class="barb-head" style="border-bottom-color: ${levelInfo.color};"></span>
            </div>` : ''}
          <span class="psn-volcano-shape">${volcanoShapeSvg(levelInfo.color)}</span>
        </div>
      `;

      const customIcon = L.divIcon({
        html: markerHtml,
        className: 'custom-div-icon',
        iconSize: [44, 44],
        iconAnchor: [22, 22]
      });

      const marker = L.marker([v.lat, v.lon], { icon: customIcon });

      marker.bindPopup(`
        <div class="popup-container">
          <div class="popup-header" style="border-left: 4px solid ${levelInfo.color};">
            <h4>${v.name}</h4>
            <span class="popup-badge" style="background: ${levelInfo.color}25; color: ${levelInfo.color}; border: 1px solid ${levelInfo.color};">
              ${v.statusText}
            </span>
          </div>
          <div class="popup-body">
            ${v.elevation ? `<div class="popup-row"><span>Elevasi:</span> <strong>${v.elevation} mdpl</strong></div>` : ''}
            <div class="popup-row"><span>Provinsi:</span> <strong>${v.province || '-'}</strong></div>
            ${v.lastEruption ? `<div class="popup-row"><span>Erupsi Terakhir:</span> <strong>${v.lastEruption}</strong></div>` : ''}
            ${v.ashColumnMeters ? `<div class="popup-row"><span>Kolom Abu:</span> <strong>${v.ashColumnMeters} m (${v.currentAshDirection || '-'})</strong></div>` : ''}
            ${v.dangerRadiusKm ? `<div class="popup-row"><span>Zona Bahaya:</span> <strong style="color: #ef4444;">Radius ${v.dangerRadiusKm} km</strong></div>` : ''}
          </div>
        </div>
      `, { className: 'dark-leaflet-popup' });
      if (externalDetail) marker.unbindPopup();

      marker.on('click', () => onSelectItem('volcano', v));
      vGroup.addLayer(marker);
    });
  }, [volcanoes, layers.volcanoes, windService]);

  // 6. Render Kualitas Udara
  useEffect(() => {
    const aqiGroup = layerGroupsRef.current.airQuality;
    if (!aqiGroup) return;
    aqiGroup.clearLayers();

    if (!layers.airQuality) return;

    airQuality.forEach(st => {
      const validAt = st.timestamp
        ? new Intl.DateTimeFormat('id-ID', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }).format(new Date(st.timestamp))
        : '—';
      const dominantKey = POLLUTANT_KEY_BY_LABEL[st.dominantPollutant];
      const dominantValue = dominantKey ? st.pollutants?.[dominantKey]?.value : null;
      const dominantIndex = dominantKey ? st.ispuSubIndices?.[dominantKey] : null;
      const iconHtml = `
        <div class="psn-aqi-bubble" style="background: ${st.color}cc; border: 1.5px solid #fff; box-shadow: 0 0 10px ${st.color};">
          <span>${st.aqi}</span>
        </div>
      `;

      const customIcon = L.divIcon({
        html: iconHtml,
        className: 'custom-div-icon',
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });

      const marker = L.marker([st.lat, st.lon], { icon: customIcon });
      marker.bindPopup(`
        <div class="popup-container">
          <div class="popup-header" style="border-left: 4px solid ${st.color};">
            <h4>${st.name}</h4>
            <span class="popup-badge" style="background: ${st.color}25; color: ${st.color}; border: 1px solid ${st.color};">
              AQI (US) ${st.aqi} • ${st.category}
            </span>
          </div>
          <div class="popup-body">
            <div class="popup-row"><span>ISPU:</span> <strong>${st.ispu ?? '—'}${st.ispuCategory ? ` • ${st.ispuCategory}` : ''}</strong></div>
            <div class="popup-row"><span>Pemicu ISPU:</span> <strong>${st.dominantPollutant || '—'}${dominantValue != null ? ` ${dominantValue} μg/m³` : ''}${dominantIndex != null ? ` • sub-indeks ${dominantIndex}` : ''}</strong></div>
            <div class="popup-row"><span>Metode ISPU:</span> <strong>Permen LHK 14/2020</strong></div>
            <div class="popup-row"><span>Polutan dominan:</span> <strong>${st.dominantPollutant || '—'}</strong></div>
            <div class="popup-row"><span>PM2.5:</span> <strong>${st.pollutants.pm2_5.value} μg/m³</strong></div>
            <div class="popup-row"><span>PM10:</span> <strong>${st.pollutants.pm10.value} μg/m³</strong></div>
            <div class="popup-row"><span>Waktu data:</span> <strong>${validAt}${st.isForecast ? ' • prakiraan' : ''}</strong></div>
            <div class="popup-row"><span>Sumber:</span> <strong>Open-Meteo/CAMS</strong></div>
          </div>
        </div>
      `, { className: 'dark-leaflet-popup' });
      if (externalDetail) marker.unbindPopup();

      marker.on('click', () => onSelectItem('airQuality', st));
      aqiGroup.addLayer(marker);
    });
  }, [airQuality, layers.airQuality]);

  // 7. Render SO2 & Clouds
  useEffect(() => {
    const so2Group = layerGroupsRef.current.so2;
    const cloudGroup = layerGroupsRef.current.clouds;
    if (!so2Group || !cloudGroup) return;

    so2Group.clearLayers();
    cloudGroup.clearLayers();

    if (layers.so2) {
      const activeCraters = [
        [-7.5407, 110.4457], // Merapi
        [-8.5389, 122.7689], // Lewotobi
        [2.3000, 125.3700]   // Ruang
      ];
      activeCraters.forEach(pos => {
        const circle = L.circle(pos, {
          radius: 35000,
          color: '#eab308',
          weight: 1,
          dashArray: '2, 6',
          fillColor: '#facc15',
          fillOpacity: 0.18
        });
        circle.bindTooltip('Konsentrasi Emisi SO2 Vulkanik Tinggi', { sticky: true });
        so2Group.addLayer(circle);
      });
    }

    if (layers.clouds) {
      const cloudPuffs = [
        [-1.5, 115.0, 120000],
        [-6.5, 107.5, 90000],
        [1.0, 102.0, 110000],
        [-4.5, 138.0, 150000]
      ];
      cloudPuffs.forEach(([lat, lon, rad]) => {
        const c = L.circle([lat, lon], {
          radius: rad,
          stroke: false,
          fillColor: '#ffffff',
          fillOpacity: 0.12
        });
        cloudGroup.addLayer(c);
      });
    }
  }, [layers.so2, layers.clouds]);

  // 8. Render Weather Layer Markers
  useEffect(() => {
    const weatherGroup = layerGroupsRef.current.weather;
    if (!weatherGroup) return;

    weatherGroup.clearLayers();
    if (!layers.weather || !weatherStations || weatherStations.length === 0) return;

    weatherStations.forEach(st => {
      const cur = st.current || {};
      const hasLaharRisk = st.hazards && st.hazards.some(h => h.id.includes('lahar'));

      // Icon emoji / symbol
      const iconEmoji = cur.weatherIcon === 'Sun' ? '☀️'
        : cur.weatherIcon === 'SunMedium' ? '🌤️'
        : cur.weatherIcon === 'CloudSun' ? '⛅'
        : cur.weatherIcon === 'Cloud' ? '☁️'
        : cur.weatherIcon === 'CloudFog' ? '🌫️'
        : cur.weatherIcon === 'CloudDrizzle' ? '🌦️'
        : cur.weatherIcon === 'CloudRain' ? '🌧️'
        : cur.weatherIcon === 'CloudLightning' ? '⛈️'
        : cur.weatherIcon === 'Zap' ? '⚡'
        : '⛅';

      const iconHtml = `
        <div class="weather-map-badge ${hasLaharRisk ? 'lahar-alert-pulse' : ''}" style="border-color: ${cur.weatherColor || '#38bdf8'};">
          <span class="w-emoji">${iconEmoji}</span>
          <span class="w-temp">${cur.temp !== undefined ? cur.temp : '--'}°</span>
          ${hasLaharRisk ? '<span class="w-dot-danger" title="Waspada Lahar Dingin"></span>' : ''}
        </div>
      `;

      const customIcon = L.divIcon({
        html: iconHtml,
        className: 'custom-weather-icon',
        iconSize: [56, 24],
        iconAnchor: [28, 12]
      });

      const marker = L.marker([st.lat, st.lon], { icon: customIcon });
      marker.bindPopup(`
        <div class="popup-container">
          <div class="popup-header" style="border-left: 4px solid ${cur.weatherColor || '#38bdf8'};">
            <h4>${st.name}</h4>
            <span class="popup-badge" style="background: ${cur.weatherColor || '#38bdf8'}25; color: ${cur.weatherColor || '#38bdf8'}; border: 1px solid ${cur.weatherColor || '#38bdf8'};">
              ${cur.weatherLabel || 'Cuaca'} • ${cur.temp}°C
            </span>
          </div>
          <div class="popup-body">
            <div class="popup-row"><span>Suhu Terasa:</span> <strong>${cur.feelsLike}°C</strong></div>
            <div class="popup-row"><span>Kelembaban:</span> <strong>${cur.humidity}%</strong></div>
            <div class="popup-row"><span>Kecepatan Angin:</span> <strong>${cur.windSpeed} km/jam</strong></div>
            ${hasLaharRisk ? '<div class="popup-alert-row" style="color: #f59e0b; margin-top: 6px;">⚠️ Waspada Aliran Lahar di Alur Sungai</div>' : ''}
          </div>
        </div>
      `, { className: 'dark-leaflet-popup' });
      if (externalDetail) marker.unbindPopup();

      marker.on('click', () => onSelectItem('weather', st));
      weatherGroup.addLayer(marker);
    });
  }, [weatherStations, layers.weather]);

  // 9. Fly to Coordinates
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !flyToCoord) return;
    map.flyTo([flyToCoord.lat, flyToCoord.lon], flyToCoord.zoom || 8, { duration: 1.6 });
  }, [flyToCoord]);

  return (
    <div className="psn-map-wrapper">
      <div id="map" ref={mapRef} className="psn-map-canvas"></div>
      <canvas ref={thermalCanvasRef} className="psn-thermal-canvas-layer"></canvas>
      <canvas ref={windCanvasRef} className="psn-wind-canvas-layer"></canvas>
    </div>
  );
}
