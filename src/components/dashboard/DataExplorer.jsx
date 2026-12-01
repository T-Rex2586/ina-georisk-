import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  Mountain,
  Search,
  ShieldAlert,
  Table2,
  Wind
} from 'lucide-react';
import KpiCard from './KpiCard';

const PAGE_SIZE = 10;

const SUB_TABS = [
  { id: 'risk', label: 'Skor Risiko Provinsi', icon: ShieldAlert },
  { id: 'air', label: 'Kualitas Udara & Cuaca', icon: Wind },
  { id: 'hotspot', label: 'Titik Panas', icon: Flame },
  { id: 'volcano', label: 'Status Gunung Api', icon: Mountain }
];

const DEFAULT_SORT = {
  risk: { key: 'date', dir: 'desc' },
  air: { key: 'date', dir: 'desc' },
  hotspot: { key: 'ingestedAtUtc', dir: 'desc' },
  volcano: { key: 'levelRank', dir: 'desc' }
};

const NUMERIC_KEYS = {
  risk: new Set([
    'riskLevel',
    'compositeRiskScore',
    'fireRiskScore',
    'airQualityRiskScore',
    'pm25Max',
    'usAqiMax',
    'hotspotCount50km',
    'frpSum50km',
    'mcdBurnedScarTilesCount'
  ]),
  air: new Set([
    'aqiCategory',
    'pm25',
    'pm10',
    'co',
    'no2',
    'so2',
    'o3',
    'usAqi',
    'temperature',
    'humidity',
    'windSpeed',
    'precipitation'
  ]),
  hotspot: new Set([
    'fireIntensityClass',
    'frp',
    'brightness',
    'confidence',
    'latitude',
    'longitude'
  ]),
  volcano: new Set(['levelRank'])
};

function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: digits
  }).format(Number(value));
}

function formatDate(iso) {
  if (!iso) return '—';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

function riskClass(level) {
  return `fs-gold-risk fs-gold-risk--${String(level || '').toLowerCase()}`;
}

function volcanoLevelClass(levelRank) {
  return `fs-gold-volcano-level fs-gold-volcano-level--${levelRank || 0}`;
}

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function SortHeader({ label, sortKey, sort, onSort }) {
  const active = sort.key === sortKey;
  const arrow = active ? (sort.dir === 'desc' ? ' ↓' : ' ↑') : '';

  return (
    <th
      className={`is-sortable ${active ? 'is-sorted' : ''}`}
      onClick={() => onSort(sortKey)}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      title="Klik untuk mengurutkan"
    >
      {label}
      {arrow}
    </th>
  );
}

function downloadCsv(filename, headers, rows) {
  const lines = [headers.join(',')];
  rows.forEach((row) => lines.push(row.map(csvEscape).join(',')));
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;'
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function DataExplorer({
  riskRows = [],
  riskLatest = [],
  airRows = [],
  airLatest = [],
  volcanoItems = [],
  hotspots = []
}) {
  const [tab, setTab] = useState('risk');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState(DEFAULT_SORT.risk);

  const unhealthyCount = airLatest.filter((row) =>
    ['Tidak Sehat', 'Tidak Sehat (Sensitif)'].includes(row.aqiCategory)
  ).length;
  const highRiskCount = riskLatest.filter((row) => row.riskLevel === 'Tinggi').length;
  const highVolcanoCount = volcanoItems.filter((item) => item.isHighAlert).length;
  const hotspotHighCount = hotspots.filter(
    (item) => item.fireIntensityClass === 'Tinggi'
  ).length;
  const hotspotFrp50Count = hotspots.filter((item) => Number(item.frp) >= 50).length;

  const filterOptions = useMemo(() => {
    if (tab === 'risk') return ['all', 'Rendah', 'Sedang', 'Tinggi'];
    if (tab === 'air') {
      return [
        'all',
        ...new Set(airRows.map((row) => row.aqiCategory).filter(Boolean))
      ];
    }
    if (tab === 'hotspot') {
      return ['all', 'Rendah', 'Sedang', 'Tinggi'];
    }
    return ['all', 'high', '4', '3', '2', '1'];
  }, [tab, airRows]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let filtered;

    if (tab === 'risk') {
      filtered = riskRows.filter((row) => {
        if (filter !== 'all' && row.riskLevel !== filter) return false;
        if (!q) return true;
        return [row.province, row.date, row.riskLevel]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(q));
      });
    } else if (tab === 'air') {
      filtered = airRows.filter((row) => {
        if (filter !== 'all' && row.aqiCategory !== filter) return false;
        if (!q) return true;
        return [row.province, row.date, row.aqiCategory]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(q));
      });
    } else if (tab === 'hotspot') {
      filtered = hotspots.filter((row) => {
        if (filter !== 'all' && row.fireIntensityClass !== filter) return false;
        if (!q) return true;
        return [
          row.sensor,
          row.satellite,
          row.instrument,
          row.provinceApprox,
          row.fireIntensityClass,
          row.date,
          row.runSlot
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(q));
      });
    } else {
      filtered = volcanoItems.filter((item) => {
        if (filter === 'high' && !item.isHighAlert) return false;
        if (filter !== 'all' && filter !== 'high' && String(item.levelRank) !== filter) {
          return false;
        }
        if (!q) return true;
        return [item.volcanoName, item.province, item.activityLevel]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(q));
      });
    }

    const sortValue = (row) => {
      if (tab === 'risk') {
        if (sort.key === 'date') return row.date || '';
        if (sort.key === 'province') return row.province || '';
        if (sort.key === 'riskLevel') {
          return { Rendah: 1, Sedang: 2, Tinggi: 3 }[row.riskLevel] || 0;
        }
        return Number(row[sort.key]) || 0;
      }
      if (tab === 'air') {
        if (sort.key === 'date') return row.date || '';
        if (sort.key === 'province') return row.province || '';
        if (sort.key === 'aqiCategory') {
          return (
            {
              Baik: 1,
              Sedang: 2,
              'Tidak Sehat (Sensitif)': 3,
              'Tidak Sehat': 4
            }[row.aqiCategory] || 0
          );
        }
        return Number(row[sort.key]) || 0;
      }
      if (tab === 'hotspot') {
        if (sort.key === 'ingestedAtUtc') return row.ingestedAtUtc || '';
        if (sort.key === 'runSlot') return row.runSlot || '';
        if (sort.key === 'date') return row.date || '';
        if (sort.key === 'provinceApprox') return row.provinceApprox || '';
        if (sort.key === 'sensor') return row.sensor || '';
        if (sort.key === 'satellite') return row.satellite || '';
        if (sort.key === 'fireIntensityClass') {
          return { Rendah: 1, Sedang: 2, Tinggi: 3 }[row.fireIntensityClass] || 0;
        }
        return Number(row[sort.key]) || 0;
      }
      if (sort.key === 'volcanoName') return row.volcanoName || '';
      if (sort.key === 'province') return row.province || '';
      if (sort.key === 'activityLevel') return row.activityLevel || '';
      if (sort.key === 'scrapedAtUtc') return row.scrapedAtUtc || row.scrapedDate || '';
      return Number(row[sort.key]) || 0;
    };

    const compare = (a, b) => {
      const av = sortValue(a);
      const bv = sortValue(b);
      const result =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sort.dir === 'asc' ? result : -result;
    };

    return filtered.sort((a, b) => {
      const primary = compare(a, b);
      if (primary !== 0) return primary;
      if (tab === 'risk') {
        return (Number(b.compositeRiskScore) || 0) - (Number(a.compositeRiskScore) || 0);
      }
      if (tab === 'air') {
        return (Number(b.usAqi) || 0) - (Number(a.usAqi) || 0);
      }
      if (tab === 'hotspot') {
        return (Number(b.frp) || 0) - (Number(a.frp) || 0);
      }
      return String(a.volcanoName || '').localeCompare(String(b.volcanoName || ''));
    });
  }, [tab, riskRows, airRows, volcanoItems, hotspots, query, filter, sort]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = rows.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE);

  const changeTab = (nextTab) => {
    setTab(nextTab);
    setFilter('all');
    setSort(DEFAULT_SORT[nextTab]);
    setPage(0);
  };

  const handleSort = (key) => {
    setSort((previous) => {
      if (previous.key === key) {
        return { key, dir: previous.dir === 'desc' ? 'asc' : 'desc' };
      }
      const numeric =
        NUMERIC_KEYS[tab]?.has(key) ||
        key === 'date' ||
        key === 'levelRank' ||
        key === 'ingestedAtUtc' ||
        key === 'runSlot';
      return { key, dir: numeric ? 'desc' : 'asc' };
    });
    setPage(0);
  };

  const changeQuery = (value) => {
    setQuery(value);
    setPage(0);
  };

  const changeFilter = (value) => {
    setFilter(value);
    setPage(0);
  };

  const handleExport = () => {
    if (tab === 'risk') {
      downloadCsv(
        'georisk-risiko-provinsi.csv',
        [
          'provinsi',
          'tanggal',
          'tingkat_risiko',
          'skor_komposit',
          'risiko_kebakaran',
          'risiko_kualitas_udara',
          'pm25_maks',
          'aqi_maks',
          'titik_panas_50km',
          'frp_50km',
          'burned_scar_tile'
        ],
        rows.map((row) => [
          row.province,
          row.date,
          row.riskLevel,
          row.compositeRiskScore,
          row.fireRiskScore,
          row.airQualityRiskScore,
          row.pm25Max,
          row.usAqiMax,
          row.hotspotCount50km,
          row.frpSum50km,
          row.mcdBurnedScarTilesCount
        ])
      );
      return;
    }

    if (tab === 'air') {
      downloadCsv(
        'georisk-kualitas-udara.csv',
        [
          'provinsi',
          'tanggal',
          'pm25',
          'pm10',
          'co',
          'no2',
          'so2',
          'o3',
          'aqi',
          'kategori_aqi',
          'suhu',
          'kelembapan',
          'angin',
          'presipitasi'
        ],
        rows.map((row) => [
          row.province,
          row.date,
          row.pm25,
          row.pm10,
          row.co,
          row.no2,
          row.so2,
          row.o3,
          row.usAqi,
          row.aqiCategory,
          row.temperature,
          row.humidity,
          row.windSpeed,
          row.precipitation
        ])
      );
      return;
    }

    if (tab === 'hotspot') {
      downloadCsv(
        'georisk-titik-panas.csv',
        [
          'waktu_ingest',
          'tanggal_run',
          'latitude',
          'longitude',
          'frp_mw',
          'brightness_k',
          'sensor',
          'satelit',
          'instrumen',
          'keyakinan',
          'intensitas',
          'provinsi_perkiraan',
          'burned_scar',
          'tile'
        ],
        rows.map((row) => [
          row.ingestedAtUtc,
          row.runSlot,
          row.latitude,
          row.longitude,
          row.frp,
          row.brightness,
          row.sensor,
          row.satellite,
          row.instrument,
          row.confidence,
          row.fireIntensityClass,
          row.provinceApprox,
          row.inBurnedScarTile ? 'ya' : 'tidak',
          row.mcdTileId
        ])
      );
      return;
    }

    downloadCsv(
      'georisk-gunung-api.csv',
      ['gunung', 'provinsi', 'level_aktivitas', 'level_rank', 'diperbarui', 'laporan'],
      rows.map((item) => [
        item.volcanoName,
        item.province,
        item.activityLevel,
        item.levelRank,
        item.scrapedAtUtc || item.scrapedDate,
        item.detailUrl
      ])
    );
  };

  return (
    <div className="fs-gold-data-explorer">
      <div className="fs-gold-kpis fs-gold-kpis--data">
        <KpiCard icon={Table2} label="Provinsi Terpantau" value={riskLatest.length} hint="Data pada tanggal acuan" />
        <KpiCard
          icon={ShieldAlert}
          label="Provinsi Risiko Tinggi"
          value={highRiskCount}
          hint="Skor komposit > 50"
          tone="danger"
        />
        <KpiCard
          icon={Wind}
          label="Provinsi AQI Tidak Sehat"
          value={unhealthyCount}
          hint="Tidak Sehat / Sensitif"
          tone="warning"
        />
        <KpiCard
          icon={Mountain}
          label="Gunung Siaga/Awas"
          value={highVolcanoCount}
          hint="Level III–IV"
          tone="danger"
        />
        <KpiCard
          icon={Flame}
          label="Titik Panas"
          value={hotspots.length}
          hint={`${hotspotHighCount} intensitas tinggi · ${hotspotFrp50Count} FRP ≥ 50 MW`}
          tone="danger"
        />
      </div>

      <div className="fs-gold-tabs fs-gold-tabs--sub" role="tablist" aria-label="Jenis data">
        {SUB_TABS.map((item) => {
          const Icon = item.icon;
          const count =
            item.id === 'risk'
              ? riskRows.length
              : item.id === 'air'
                ? airRows.length
                : item.id === 'hotspot'
                  ? hotspots.length
                  : volcanoItems.length;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`fs-gold-tab ${tab === item.id ? 'is-active' : ''}`}
              onClick={() => changeTab(item.id)}
            >
              <Icon size={14} />
              {item.label}
              <span className="fs-gold-tab__count">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="fs-gold-data-toolbar">
        <label className="fs-gold-data-search">
          <Search size={14} />
          <input
            type="search"
            value={query}
            placeholder={
              tab === 'risk'
                ? 'Cari provinsi, tanggal, atau level…'
                : tab === 'air'
                  ? 'Cari provinsi, tanggal, atau kategori…'
                  : 'Cari gunung, provinsi, atau level…'
            }
            onChange={(event) => changeQuery(event.target.value)}
          />
        </label>

        <select value={filter} onChange={(event) => changeFilter(event.target.value)}>
          {filterOptions.map((option) => (
            <option key={option} value={option}>
              {option === 'all'
                ? 'Semua'
                : option === 'high'
                  ? 'Siaga + Awas'
                  : tab === 'volcano'
                    ? `Level ${option}`
                    : option}
            </option>
          ))}
        </select>

        <span className="fs-gold-data-hint">Klik judul kolom untuk mengurutkan.</span>

        <button type="button" className="fs-gold-button" onClick={handleExport}>
          <Download size={14} /> CSV
        </button>
      </div>

      <div className="fs-gold-table-scroll">
        {pageRows.length === 0 ? (
          <p className="fs-gold-empty">Tidak ada data yang cocok.</p>
        ) : tab === 'risk' ? (
          <table className="fs-gold-table fs-gold-table--data">
            <thead>
              <tr>
                <SortHeader label="Provinsi" sortKey="province" sort={sort} onSort={handleSort} />
                <SortHeader label="Tanggal" sortKey="date" sort={sort} onSort={handleSort} />
                <SortHeader label="Tingkat Risiko" sortKey="riskLevel" sort={sort} onSort={handleSort} />
                <SortHeader label="Skor Komposit" sortKey="compositeRiskScore" sort={sort} onSort={handleSort} />
                <SortHeader label="Risiko Kebakaran" sortKey="fireRiskScore" sort={sort} onSort={handleSort} />
                <SortHeader label="Risiko Udara" sortKey="airQualityRiskScore" sort={sort} onSort={handleSort} />
                <SortHeader label="PM2.5 Maks (µg/m³)" sortKey="pm25Max" sort={sort} onSort={handleSort} />
                <SortHeader label="AQI Maks" sortKey="usAqiMax" sort={sort} onSort={handleSort} />
                <SortHeader label="Titik Panas (50 km)" sortKey="hotspotCount50km" sort={sort} onSort={handleSort} />
                <SortHeader label="FRP (MW)" sortKey="frpSum50km" sort={sort} onSort={handleSort} />
                <SortHeader label="Burned Scar (tile)" sortKey="mcdBurnedScarTilesCount" sort={sort} onSort={handleSort} />
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr key={`${row.province}-${row.date}`}>
                  <td>{row.province}</td>
                  <td>{formatDate(row.date)}</td>
                  <td><span className={riskClass(row.riskLevel)}>{row.riskLevel || '—'}</span></td>
                  <td>{formatNumber(row.compositeRiskScore)}</td>
                  <td>{formatNumber(row.fireRiskScore)}</td>
                  <td>{formatNumber(row.airQualityRiskScore)}</td>
                  <td>{formatNumber(row.pm25Max)}</td>
                  <td>{formatNumber(row.usAqiMax, 0)}</td>
                  <td>{formatNumber(row.hotspotCount50km, 0)}</td>
                  <td>{formatNumber(row.frpSum50km)}</td>
                  <td>{formatNumber(row.mcdBurnedScarTilesCount, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : tab === 'air' ? (
          <table className="fs-gold-table fs-gold-table--data">
            <thead>
              <tr>
                <SortHeader label="Provinsi" sortKey="province" sort={sort} onSort={handleSort} />
                <SortHeader label="Tanggal" sortKey="date" sort={sort} onSort={handleSort} />
                <SortHeader label="PM2.5 (µg/m³)" sortKey="pm25" sort={sort} onSort={handleSort} />
                <SortHeader label="PM10" sortKey="pm10" sort={sort} onSort={handleSort} />
                <SortHeader label="CO" sortKey="co" sort={sort} onSort={handleSort} />
                <SortHeader label="NO2" sortKey="no2" sort={sort} onSort={handleSort} />
                <SortHeader label="SO2" sortKey="so2" sort={sort} onSort={handleSort} />
                <SortHeader label="O3" sortKey="o3" sort={sort} onSort={handleSort} />
                <SortHeader label="AQI" sortKey="usAqi" sort={sort} onSort={handleSort} />
                <SortHeader label="Kategori AQI" sortKey="aqiCategory" sort={sort} onSort={handleSort} />
                <SortHeader label="Suhu (°C)" sortKey="temperature" sort={sort} onSort={handleSort} />
                <SortHeader label="Kelembapan (%)" sortKey="humidity" sort={sort} onSort={handleSort} />
                <SortHeader label="Angin (m/s)" sortKey="windSpeed" sort={sort} onSort={handleSort} />
                <SortHeader label="Presipitasi (mm)" sortKey="precipitation" sort={sort} onSort={handleSort} />
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr key={`${row.province}-${row.date}`}>
                  <td>{row.province}</td>
                  <td>{formatDate(row.date)}</td>
                  <td>{formatNumber(row.pm25)}</td>
                  <td>{formatNumber(row.pm10)}</td>
                  <td>{formatNumber(row.co)}</td>
                  <td>{formatNumber(row.no2)}</td>
                  <td>{formatNumber(row.so2)}</td>
                  <td>{formatNumber(row.o3)}</td>
                  <td>{formatNumber(row.usAqi, 0)}</td>
                  <td>{row.aqiCategory || '—'}</td>
                  <td>{formatNumber(row.temperature)}</td>
                  <td>{formatNumber(row.humidity, 0)}</td>
                  <td>{formatNumber(row.windSpeed)}</td>
                  <td>{formatNumber(row.precipitation)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : tab === 'hotspot' ? (
          <div>
            <table className="fs-gold-table fs-gold-table--data fs-gold-table--hotspot">
              <thead>
                <tr>
                  <SortHeader label="Waktu" sortKey="ingestedAtUtc" sort={sort} onSort={handleSort} />
                  <SortHeader label="Run Slot" sortKey="runSlot" sort={sort} onSort={handleSort} />
                  <SortHeader label="Posisi (lat, lon)" sortKey="latitude" sort={sort} onSort={handleSort} />
                  <SortHeader label="FRP (MW)" sortKey="frp" sort={sort} onSort={handleSort} />
                  <SortHeader label="Brightness (K)" sortKey="brightness" sort={sort} onSort={handleSort} />
                  <SortHeader label="Sensor" sortKey="sensor" sort={sort} onSort={handleSort} />
                  <SortHeader label="Satelit" sortKey="satellite" sort={sort} onSort={handleSort} />
                  <SortHeader label="Keyakinan" sortKey="confidence" sort={sort} onSort={handleSort} />
                  <SortHeader label="Intensitas" sortKey="fireIntensityClass" sort={sort} onSort={handleSort} />
                  <SortHeader label="Wilayah (perkiraan)" sortKey="provinceApprox" sort={sort} onSort={handleSort} />
                  <th>Burned Scar</th>
                  <th>Tile</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={`${row.ingestedAtUtc}-${row.latitude}-${row.longitude}`}>
                    <td>{formatDateTime(row.ingestedAtUtc)}</td>
                    <td>{row.runSlot || '—'}</td>
                    <td>
                      {Number.isFinite(Number(row.latitude))
                        ? Number(row.latitude).toFixed(3)
                        : '—'}
                      ,{' '}
                      {Number.isFinite(Number(row.longitude))
                        ? Number(row.longitude).toFixed(3)
                        : '—'}
                    </td>
                    <td>{formatNumber(row.frp)}</td>
                    <td>{formatNumber(row.brightness)}</td>
                    <td>{row.sensor || '—'}</td>
                    <td>{row.satellite || '—'}</td>
                    <td>{formatNumber(row.confidence, 0)}</td>
                    <td>
                      <span
                        className={`fs-gold-intensity fs-gold-intensity--${String(
                          row.fireIntensityClass || ''
                        ).toLowerCase()}`}
                      >
                        {row.fireIntensityClass || '—'}
                      </span>
                    </td>
                    <td>{row.provinceApprox || '—'}</td>
                    <td>{row.inBurnedScarTile ? 'Ya' : 'Tidak'}</td>
                    <td>{row.mcdTileId || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <table className="fs-gold-table fs-gold-table--data fs-gold-table--volcano-data">
            <thead>
              <tr>
                <SortHeader label="Gunung" sortKey="volcanoName" sort={sort} onSort={handleSort} />
                <SortHeader label="Provinsi" sortKey="province" sort={sort} onSort={handleSort} />
                <SortHeader label="Level Aktivitas" sortKey="levelRank" sort={sort} onSort={handleSort} />
                <SortHeader label="Diperbarui" sortKey="scrapedAtUtc" sort={sort} onSort={handleSort} />
                <th>Laporan</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((item) => (
                <tr
                  key={`${item.volcanoName}-${item.scrapedAtUtc || item.scrapedDate}`}
                  className={item.isHighAlert ? 'is-high-alert' : undefined}
                >
                  <td>{item.volcanoName}</td>
                  <td>{item.province}</td>
                  <td>
                    <span className={volcanoLevelClass(item.levelRank)}>
                      {item.activityLevel}
                    </span>
                  </td>
                  <td>{formatDateTime(item.scrapedAtUtc)}</td>
                  <td>
                    {item.detailUrl ? (
                      <a
                        className="fs-gold-text-link"
                        href={item.detailUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Detail
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="fs-gold-pagination">
        <button
          type="button"
          className="fs-gold-button"
          onClick={() => setPage((value) => Math.max(0, value - 1))}
          disabled={currentPage === 0}
        >
          <ChevronLeft size={14} /> Sebelumnya
        </button>
        <span>
          Halaman {currentPage + 1} dari {pageCount} · {rows.length} baris
        </span>
        <button
          type="button"
          className="fs-gold-button"
          onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
          disabled={currentPage >= pageCount - 1}
        >
          Berikutnya <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
