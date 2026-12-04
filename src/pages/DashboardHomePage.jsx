import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CloudRain,
  Droplets,
  Flame,
  Gauge,
  LayoutDashboard,
  Mountain,
  RefreshCw,
  Thermometer,
  Wind
} from 'lucide-react';
import { useGoldDashboard } from '../hooks/useGoldDashboard';
import KpiCard from '../components/dashboard/KpiCard';
import NationalTrendChart from '../components/dashboard/NationalTrendChart';
import AqiDistribution from '../components/dashboard/AqiDistribution';
import PollutantPanel from '../components/dashboard/PollutantPanel';
import WeatherScatter from '../components/dashboard/WeatherScatter';
import WeatherTrendChart from '../components/dashboard/WeatherTrendChart';
import PollutantHeatmap from '../components/dashboard/PollutantHeatmap';
import HotspotIntensityChart from '../components/dashboard/HotspotIntensityChart';
import HotspotScatter from '../components/dashboard/HotspotScatter';
import HotspotTimeline from '../components/dashboard/HotspotTimeline';
import HotspotProvinceChart from '../components/dashboard/HotspotProvinceChart';
import HotspotFrpTrendChart from '../components/dashboard/HotspotFrpTrendChart';
import AirQualityTrendChart from '../components/dashboard/AirQualityTrendChart';
import TopAqiProvincesChart from '../components/dashboard/TopAqiProvincesChart';
import VolcanoLevelChart from '../components/dashboard/VolcanoLevelChart';
import VolcanoProvinceChart from '../components/dashboard/VolcanoProvinceChart';
import VolcanoList from '../components/dashboard/VolcanoList';
import ProvinceDataTable from '../components/dashboard/ProvinceDataTable';
import GoldFilterBar, {
  formatDateLong,
  formatPeriod
} from '../components/dashboard/GoldFilterBar';
import MetricGlossary from '../components/dashboard/MetricGlossary';

const TABS = [
  { id: 'ringkasan', label: 'Ringkasan', icon: LayoutDashboard },
  { id: 'hotspot', label: 'Titik Panas', icon: Flame },
  { id: 'udara', label: 'Udara & Cuaca', icon: Wind },
  { id: 'magma', label: 'Magma', icon: Mountain }
];

function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: digits
  }).format(Number(value));
}

function buildDelta(latest, previous, key) {
  if (!latest || !previous) return undefined;
  const current = Number(latest[key]);
  const prior = Number(previous[key]);
  if (!Number.isFinite(current) || !Number.isFinite(prior)) return undefined;
  const value = current - prior;
  return { value, good: value <= 0 };
}

function getGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 19) return 'Selamat sore';
  return 'Selamat malam';
}

function averageOf(rows, key) {
  const values = rows
    .map((row) => Number(row[key]))
    .filter((value) => Number.isFinite(value));
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export default function DashboardHomePage() {
  const { data, source, loading, error, filters, setFilters, reload } = useGoldDashboard();
  const [activeTab, setActiveTab] = useState('ringkasan');

  if (loading && !data) {
    return (
      <div className="fs-gold-page">
        <div className="fs-gold-loading">Memuat data Gold…</div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="fs-gold-page">
        <div className="fs-gold-error">
          <AlertTriangle size={20} />
          <div>
            <strong>Gagal memuat data dashboard</strong>
            <p>{error.message}</p>
          </div>
          <button type="button" className="fs-gold-button" onClick={reload}>
            <RefreshCw size={14} /> Coba lagi
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const meta = data.meta;
  const latest = data.kpi?.latest;
  const previous = data.kpi?.previous;
  const isProvince = filters.province !== 'all';
  const pointDateLabel = formatDateLong(latest?.date);
  const scopeLabel = isProvince ? filters.province : 'Nasional';
  const kpiHint = `${scopeLabel} · ${pointDateLabel}`;
  const hotspotSummary = data.hotspotSummary || {};
  const hotspotDod = hotspotSummary.dod ?? 0;
  const hotspotPeriod = formatPeriod(filters.from, filters.to);

  const volcanoItems = data.volcanoItems || [];
  const highAlertCount = volcanoItems.filter((item) => item.isHighAlert).length;
  const level4Count = volcanoItems.filter((item) => item.levelRank === 4).length;
  const level3Count = volcanoItems.filter((item) => item.levelRank === 3).length;
  const volcanoUpdated = data.volcanoLastUpdated
    ? new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(data.volcanoLastUpdated))
    : '—';

  const greeting = getGreeting();
  const isLive = source === 'live';
  const weatherRows = data.weatherScatter || [];
  const avgTemperature = averageOf(weatherRows, 'temperature');
  const avgHumidity = averageOf(weatherRows, 'humidity');
  const avgPrecipitation = averageOf(weatherRows, 'precipitation');

  return (
    <div className="fs-dash-home">
      <section className="fs-dash-hero">
        <div className="fs-dash-hero__overlay" />
        <div className="fs-dash-hero__content">
          <div className="fs-dash-hero__top">
            <div className="fs-dash-hero__intro">
              <span className="fs-dash-hero__eyebrow">DASHBOARD PEMERINTAH</span>
              <h1>
                {greeting}, <span>{isProvince ? filters.province : 'Indonesia'}</span>
              </h1>
              <p className="fs-dash-hero__sub">
                Ringkasan titik panas, kualitas udara, dan gunung api dalam satu
                pandangan.
              </p>
              <div className="fs-dash-hero__chips">
                <span className={`fs-gold-source ${isLive ? 'is-live' : 'is-snapshot'}`}>
                  <span className="fs-gold-source__dot" />
                  {isLive ? 'Live Gold' : 'Snapshot'}
                </span>
                <span className="fs-dash-chip">
                  {formatPeriod(filters.from, filters.to)}
                </span>
                <span className="fs-dash-chip">Data per {pointDateLabel}</span>
              </div>
            </div>

            <button
              type="button"
              className="fs-dash-hero__action"
              onClick={reload}
              disabled={loading}
              aria-label="Refresh data"
            >
              <RefreshCw size={16} className={loading ? 'is-spinning' : ''} />
            </button>
          </div>

          <div className="fs-dash-hero__bottom">
            <div className="fs-dash-tabs" role="tablist" aria-label="Bagian dashboard">
              {TABS.map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    className={`fs-dash-tab ${activeTab === tab.id ? 'is-active' : ''}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <Icon size={15} />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {!isLive && (
        <p className="fs-dash-alert">
          Mode snapshot: data Gold terakhir{' '}
          {formatPeriod(meta.dateRange.min, meta.dateRange.max)}.
        </p>
      )}

      <div className="fs-dash-filters">
        <GoldFilterBar
          meta={meta}
          filters={filters}
          setFilters={setFilters}
          source={source}
          loading={loading}
          onRefresh={reload}
        />
        <MetricGlossary />
      </div>

      {activeTab === 'ringkasan' && (
        <div className="fs-dash-kpi-row">
        <KpiCard
          variant="primary"
          icon={Gauge}
          label="AQI Maksimum Harian"
          value={latest?.nationalMaxAqi}
          digits={0}
          delta={buildDelta(latest, previous, 'nationalMaxAqi')}
          hint={kpiHint}
        />
        <KpiCard
          variant="primary"
          icon={Flame}
          label="Total Titik Panas"
          value={hotspotSummary.total ?? 0}
          digits={0}
          delta={{ value: hotspotDod, good: hotspotDod <= 0 }}
          hint={
            isProvince
              ? `${hotspotPeriod} · ≤50 km pusat: ${latest?.totalHotspots ?? 0}`
              : `${hotspotSummary.highIntensity ?? 0} intensitas tinggi · ${hotspotPeriod}`
          }
          tone="danger"
        />
        <KpiCard
          variant="primary"
          icon={Wind}
          label="Rata-rata PM2.5 Harian"
          value={latest?.nationalAvgPm25}
          unit=" µg/m³"
          digits={1}
          delta={buildDelta(latest, previous, 'nationalAvgPm25')}
          hint={
            isProvince && latest?.pm25Max !== null && latest?.pm25Max !== undefined
              ? `Maks ${formatNumber(latest.pm25Max, 1)} · ${kpiHint}`
              : kpiHint
          }
        />
        {isProvince ? (
          <KpiCard
            variant="primary"
            icon={AlertTriangle}
            label="Kategori AQI Provinsi"
            value={latest?.aqiCategory || '—'}
            hint={kpiHint}
            tone={latest?.citiesUnhealthyAqiCount ? 'warning' : 'default'}
          />
        ) : (
          <KpiCard
            variant="primary"
            icon={AlertTriangle}
            label="Provinsi AQI Tidak Sehat"
            value={latest?.citiesUnhealthyAqiCount}
            digits={0}
            delta={buildDelta(latest, previous, 'citiesUnhealthyAqiCount')}
            hint={`Dari ${meta.provinces.length} provinsi · ${pointDateLabel}`}
            tone="warning"
          />
        )}
        <KpiCard
          variant="primary"
          icon={Activity}
          label="Total FRP (MW)"
          value={hotspotSummary.totalFrp ?? 0}
          unit=" MW"
          digits={1}
          hint={hotspotPeriod}
        />
        <KpiCard
          variant="primary"
          icon={CloudRain}
          label="Perubahan Titik Panas (DoD)"
          value={hotspotDod}
          digits={0}
          hint={
            hotspotSummary.latestDate
              ? `Terakhir ${formatDateLong(hotspotSummary.latestDate)}`
              : hotspotPeriod
          }
          tone="warning"
        />
        </div>
      )}

      {activeTab === 'ringkasan' && (
        <div className="fs-gold-grid">
          <section className="fs-gold-panel fs-gold-panel--full">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">{isProvince ? 'PROVINSI' : 'NASIONAL'}</span>
                <h2>
                  Tren Harian AQI Maksimum & Titik Panas ·{' '}
                  {data.trend?.length ?? data.nationalTrend.length} hari
                </h2>
                <p className="fs-gold-panel__sub">
                  {isProvince ? `Data ${filters.province}` : 'Data nasional'} · AQI
                  maksimum dan jumlah titik panas per hari.
                </p>
              </div>
              <span className="fs-gold-panel__meta">
                {formatPeriod(filters.from, filters.to)}
              </span>
            </div>
            <NationalTrendChart rows={data.trend || data.nationalTrend} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">UDARA</span>
                <h2>Distribusi Kategori AQI Provinsi</h2>
                <p className="fs-gold-panel__sub">
                  Jumlah provinsi per kategori AQI pada tanggal acuan.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <AqiDistribution rows={data.aqiDistribution} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">CUACA</span>
                <h2>Tren Cuaca Harian</h2>
                <p className="fs-gold-panel__sub">
                  Rata-rata suhu dan rata-rata curah hujan per provinsi per hari pada
                  rentang tanggal terpilih.
                </p>
              </div>
              <span className="fs-gold-panel__meta">
                {formatPeriod(filters.from, filters.to)}
              </span>
            </div>
            <WeatherTrendChart rows={data.weatherScatter} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">TITIK PANAS</span>
                <h2>Distribusi Intensitas Titik Panas</h2>
                <p className="fs-gold-panel__sub">
                  Jumlah titik panas per kelas intensitas pada rentang tanggal terpilih.
                </p>
              </div>
              <span className="fs-gold-panel__meta">
                {formatPeriod(filters.from, filters.to)}
              </span>
            </div>
            <HotspotIntensityChart rows={data.hotspotSummary?.byIntensity || []} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">GUNUNG API</span>
                <h2>Distribusi Level Aktivitas Gunung Api</h2>
                <p className="fs-gold-panel__sub">
                  Level I Normal sampai IV Awas pada data terbaru.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{volcanoUpdated}</span>
            </div>
            <VolcanoLevelChart rows={data.volcanoSummary} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--full">
            <ProvinceDataTable
              rows={(data.provinceRiskLatest || []).slice(0, 8)}
              date={latest?.date}
            />
          </section>
        </div>
      )}

      {activeTab === 'hotspot' && (
        <div className="fs-gold-grid">
          <div className="fs-gold-kpis fs-gold-panel--full">
            <KpiCard
              icon={Flame}
              label="Total Titik Panas"
              value={data.hotspotSummary?.total ?? 0}
              digits={0}
              hint={formatPeriod(filters.from, filters.to)}
              tone="danger"
            />
            <KpiCard
              icon={AlertTriangle}
              label="Intensitas Tinggi"
              value={data.hotspotSummary?.highIntensity ?? 0}
              digits={0}
              hint="Kelas Tinggi"
              tone="danger"
            />
            <KpiCard
              icon={Activity}
              label="FRP ≥ 50 MW"
              value={data.hotspotSummary?.frp50 ?? 0}
              digits={0}
              hint="Titik panas intensitas tinggi"
              tone="warning"
            />
            <KpiCard
              icon={CloudRain}
              label="Di Burned Scar"
              value={data.hotspotSummary?.burnedScar ?? 0}
              digits={0}
              hint="Titik dalam area terbakar"
            />
          </div>

          <section className="fs-gold-panel fs-gold-panel--third">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">INTENSITAS</span>
                <h2>Distribusi Intensitas Titik Panas</h2>
                <p className="fs-gold-panel__sub">
                  Jumlah titik panas per kelas intensitas.
                </p>
              </div>
            </div>
            <HotspotIntensityChart rows={data.hotspotSummary?.byIntensity || []} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--wide">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">TIMELINE</span>
                <h2>Jumlah Titik Panas per Tanggal</h2>
                <p className="fs-gold-panel__sub">
                  Pilih semua intensitas atau salah satu kelas; mengikuti filter tanggal.
                </p>
              </div>
            </div>
            <HotspotTimeline rows={data.hotspotSummary?.byDate || []} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">PROVINSI</span>
                <h2>10 Provinsi dengan Titik Panas Terbanyak</h2>
                <p className="fs-gold-panel__sub">
                  Perkiraan provinsi terdekat dari posisi titik panas pada rentang ini.
                </p>
              </div>
            </div>
            <HotspotProvinceChart rows={data.hotspots || []} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">ENERGI</span>
                <h2>Tren FRP Harian</h2>
                <p className="fs-gold-panel__sub">
                  Total FRP dan jumlah titik panas intensitas tinggi per hari.
                </p>
              </div>
            </div>
            <HotspotFrpTrendChart rows={data.hotspots || []} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--full">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">SEBARAN</span>
                <h2>FRP vs Brightness Titik Panas</h2>
                <p className="fs-gold-panel__sub">
                  Warna mengikuti kelas intensitas; tooltip berisi sensor dan posisi.
                </p>
              </div>
            </div>
            <HotspotScatter rows={data.hotspots || []} />
          </section>
        </div>
      )}

      {activeTab === 'udara' && (
        <>
        <div className="fs-dash-kpi-row">
          <KpiCard
            variant="primary"
            icon={Gauge}
            label="AQI Maksimum Harian"
            value={latest?.nationalMaxAqi}
            digits={0}
            delta={buildDelta(latest, previous, 'nationalMaxAqi')}
            hint={kpiHint}
          />
          <KpiCard
            variant="primary"
            icon={Wind}
            label="Rata-rata PM2.5 Harian"
            value={latest?.nationalAvgPm25}
            unit=" µg/m³"
            digits={1}
            delta={buildDelta(latest, previous, 'nationalAvgPm25')}
            hint={
              isProvince && latest?.pm25Max !== null && latest?.pm25Max !== undefined
                ? `Maks ${formatNumber(latest.pm25Max, 1)} · ${kpiHint}`
                : kpiHint
            }
          />
          {isProvince ? (
            <KpiCard
              variant="primary"
              icon={AlertTriangle}
              label="Kategori AQI Provinsi"
              value={latest?.aqiCategory || '—'}
              hint={kpiHint}
              tone={latest?.citiesUnhealthyAqiCount ? 'warning' : 'default'}
            />
          ) : (
            <KpiCard
              variant="primary"
              icon={AlertTriangle}
              label="Provinsi AQI Tidak Sehat"
              value={latest?.citiesUnhealthyAqiCount}
              digits={0}
              delta={buildDelta(latest, previous, 'citiesUnhealthyAqiCount')}
              hint={`Dari ${meta.provinces.length} provinsi · ${pointDateLabel}`}
              tone="warning"
            />
          )}
          <KpiCard
            variant="primary"
            icon={Thermometer}
            label="Rata-rata Suhu"
            value={avgTemperature}
            unit=" °C"
            digits={1}
            hint={hotspotPeriod}
          />
          <KpiCard
            variant="primary"
            icon={Droplets}
            label="Rata-rata Kelembapan"
            value={avgHumidity}
            unit=" %"
            digits={0}
            hint={hotspotPeriod}
          />
          <KpiCard
            variant="primary"
            icon={CloudRain}
            label="Rata-rata Curah Hujan"
            value={avgPrecipitation}
            unit=" mm"
            digits={1}
            hint={hotspotPeriod}
          />
        </div>

        <div className="fs-gold-grid">
          <section className="fs-gold-panel fs-gold-panel--full">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">TREN</span>
                <h2>Tren Harian PM2.5 & PM10</h2>
                <p className="fs-gold-panel__sub">
                  Rata-rata harian partikulat pada rentang tanggal terpilih.
                </p>
              </div>
              <span className="fs-gold-panel__meta">
                {formatPeriod(filters.from, filters.to)}
              </span>
            </div>
            <AirQualityTrendChart rows={data.pollutantsDaily} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">POLUTAN</span>
                <h2>Konsentrasi Polutan per Provinsi</h2>
                <p className="fs-gold-panel__sub">
                  Pilih provinsi; satuan µg/m³.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <PollutantPanel
              rows={data.pollutants}
              referenceRows={data.pollutantReference || []}
            />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">CUACA</span>
                <h2>Hubungan Cuaca dengan PM2.5</h2>
                <p className="fs-gold-panel__sub">
                  Setiap titik = provinsi/tanggal; pilih sumbu cuaca untuk dibandingkan.
                </p>
              </div>
            </div>
            <WeatherScatter rows={data.weatherScatter} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">AQI</span>
                <h2>10 Provinsi dengan AQI Tertinggi</h2>
                <p className="fs-gold-panel__sub">
                  Nilai AQI pada tanggal acuan; warna mengikuti kategori AQI.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <TopAqiProvincesChart rows={data.pollutants} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">UDARA</span>
                <h2>Distribusi Kategori AQI Provinsi</h2>
                <p className="fs-gold-panel__sub">
                  Jumlah provinsi per kategori AQI pada tanggal acuan.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <AqiDistribution rows={data.aqiDistribution} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--full">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">POLUTAN</span>
                <h2>Matriks Konsentrasi Polutan per Provinsi</h2>
                <p className="fs-gold-panel__sub">
                  Warna relatif per polutan; klik judul kolom untuk mengurutkan.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <PollutantHeatmap
              rows={data.pollutants}
              referenceRows={data.pollutantReference || []}
            />
          </section>
        </div>
        </>
      )}

      {activeTab === 'magma' && (
        <div className="fs-gold-grid">
          <div className="fs-gold-kpis fs-gold-panel--full">
            <KpiCard
              icon={Mountain}
              label="Jumlah Gunung Dipantau"
              value={volcanoItems.length}
              digits={0}
              hint={`Update ${volcanoUpdated}`}
            />
            <KpiCard
              icon={AlertTriangle}
              label="Gunung Level Siaga/Awas"
              value={highAlertCount}
              digits={0}
              hint="Level III–IV"
              tone="danger"
            />
            <KpiCard
              icon={Flame}
              label="Gunung Level IV (Awas)"
              value={level4Count}
              digits={0}
              hint="Status tertinggi"
              tone="danger"
            />
            <KpiCard
              icon={Activity}
              label="Gunung Level III (Siaga)"
              value={level3Count}
              digits={0}
              hint="Perlu kewaspadaan"
              tone="warning"
            />
          </div>

          {volcanoItems.length === 0 ? (
            <section className="fs-gold-panel fs-gold-panel--full">
              <div className="fs-gold-panel__head">
                <div>
                  <span className="fs-eyebrow">MAGMA</span>
                  <h2>Status Aktivitas Gunung Api</h2>
                  <p className="fs-gold-panel__sub">
                    {isProvince
                      ? `Tidak ada gunung api terpantau di ${filters.province}. Data gunung api bersifat nasional dan tidak mengikuti filter tanggal.`
                      : 'Belum ada data gunung api pada dataset Gold.'}
                  </p>
                </div>
                {isProvince && (
                  <button
                    type="button"
                    className="fs-gold-button"
                    onClick={() =>
                      setFilters((previous) => ({ ...previous, province: 'all' }))
                    }
                  >
                    Tampilkan semua provinsi
                  </button>
                )}
              </div>
              <p className="fs-gold-empty">
                {isProvince
                  ? 'Gunakan tombol di atas untuk menampilkan seluruh gunung api nasional.'
                  : 'Data gunung api belum tersedia.'}
              </p>
            </section>
          ) : (
            <>
              <section className="fs-gold-panel fs-gold-panel--third fs-gold-panel--magma-level">
                <div className="fs-gold-panel__head">
                  <div>
                    <span className="fs-eyebrow">MAGMA</span>
                    <h2>Distribusi Level Aktivitas Gunung Api</h2>
                    <p className="fs-gold-panel__sub">
                      Level I Normal · II Waspada · III Siaga · IV Awas.
                    </p>
                  </div>
                  <span className="fs-gold-panel__meta">{volcanoUpdated}</span>
                </div>
                <VolcanoLevelChart rows={data.volcanoSummary} />
              </section>

              <section className="fs-gold-panel fs-gold-panel--wide">
                <div className="fs-gold-panel__head">
                  <div>
                    <span className="fs-eyebrow">PROVINSI</span>
                    <h2>10 Provinsi dengan Gunung Api Terbanyak</h2>
                    <p className="fs-gold-panel__sub">
                      Warna mengikuti level tertinggi gunung di provinsi tersebut.
                    </p>
                  </div>
                </div>
                <VolcanoProvinceChart items={volcanoItems} />
              </section>

              <section className="fs-gold-panel fs-gold-panel--full">
                <div className="fs-gold-panel__head">
                  <div>
                    <span className="fs-eyebrow">STATUS</span>
                    <h2>Status Aktivitas Gunung Api</h2>
                    <p className="fs-gold-panel__sub">
                      Level aktivitas terbaru dan tautan laporan MAGMA. Data tidak
                      mengikuti filter tanggal.
                    </p>
                  </div>
                  <span className="fs-gold-panel__meta">
                    {volcanoItems.length} gunung
                  </span>
                </div>
                <VolcanoList items={volcanoItems} />
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
