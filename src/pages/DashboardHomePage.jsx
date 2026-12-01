import React, { useCallback, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CloudRain,
  Flame,
  Gauge,
  LayoutDashboard,
  Mountain,
  RefreshCw,
  ShieldAlert,
  Wind
} from 'lucide-react';
import { useGoldDashboard } from '../hooks/useGoldDashboard';
import KpiCard from '../components/dashboard/KpiCard';
import NationalTrendChart from '../components/dashboard/NationalTrendChart';
import TopRiskProvinces from '../components/dashboard/TopRiskProvinces';
import ProvinceRiskHeatmap from '../components/dashboard/ProvinceRiskHeatmap';
import RiskLevelDonut from '../components/dashboard/RiskLevelDonut';
import AqiDistribution from '../components/dashboard/AqiDistribution';
import PollutantPanel from '../components/dashboard/PollutantPanel';
import WeatherScatter from '../components/dashboard/WeatherScatter';
import PollutantHeatmap from '../components/dashboard/PollutantHeatmap';
import RiskDecompositionChart from '../components/dashboard/RiskDecompositionChart';
import TopMovers from '../components/dashboard/TopMovers';
import RiskQuadrantScatter from '../components/dashboard/RiskQuadrantScatter';
import HotspotIntensityChart from '../components/dashboard/HotspotIntensityChart';
import HotspotScatter from '../components/dashboard/HotspotScatter';
import HotspotTimeline from '../components/dashboard/HotspotTimeline';
import VolcanoLevelChart from '../components/dashboard/VolcanoLevelChart';
import VolcanoList from '../components/dashboard/VolcanoList';
import GoldFilterBar, {
  formatDateLong,
  formatPeriod
} from '../components/dashboard/GoldFilterBar';
import MetricGlossary from '../components/dashboard/MetricGlossary';

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'hotspot', label: 'Titik Panas', icon: Flame },
  { id: 'risiko', label: 'Risiko', icon: ShieldAlert },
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

export default function DashboardHomePage() {
  const { data, source, loading, error, filters, setFilters, reload } = useGoldDashboard();
  const [activeTab, setActiveTab] = useState('dashboard');

  const handleSelectProvince = useCallback(
    (province) => {
      setFilters((previous) => ({ ...previous, province }));
    },
    [setFilters]
  );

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

  return (
    <div className="fs-gold-page">
      <GoldFilterBar
        meta={meta}
        filters={filters}
        setFilters={setFilters}
        source={source}
        loading={loading}
        onRefresh={reload}
      />

      {source !== 'live' && (
        <p className="fs-gold-note">
          Mode snapshot: data Gold terakhir {formatPeriod(meta.dateRange.min, meta.dateRange.max)}.
        </p>
      )}

      <p className="fs-gold-note">
        Kondisi per {pointDateLabel} · {scopeLabel}
      </p>

      <MetricGlossary />

      <div className="fs-gold-kpis">
        <KpiCard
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
        <KpiCard
          icon={Gauge}
          label="AQI Maksimum Harian"
          value={latest?.nationalMaxAqi}
          digits={0}
          delta={buildDelta(latest, previous, 'nationalMaxAqi')}
          hint={kpiHint}
        />
        {isProvince ? (
          <KpiCard
            icon={AlertTriangle}
            label="Kategori AQI Provinsi"
            value={latest?.aqiCategory || '—'}
            hint={kpiHint}
            tone={latest?.citiesUnhealthyAqiCount ? 'warning' : 'default'}
          />
        ) : (
          <KpiCard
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
          icon={Flame}
          label="Jumlah Titik Panas (50 km)"
          value={latest?.totalHotspots}
          digits={0}
          delta={buildDelta(latest, previous, 'totalHotspots')}
          hint={
            isProvince
              ? `Radius 50 km · ${pointDateLabel}`
              : `${latest?.highIntensityHotspots ?? 0} intensitas tinggi · ${pointDateLabel}`
          }
          tone="danger"
        />
        <KpiCard
          icon={Activity}
          label="Total FRP (MW)"
          value={latest?.totalFrp}
          unit=" MW"
          digits={1}
          delta={buildDelta(latest, previous, 'totalFrp')}
          hint={
            isProvince
              ? `Radius 50 km · ${pointDateLabel}`
              : `Rata-rata ${formatNumber(latest?.avgFrp, 1)} · ${pointDateLabel}`
          }
        />
        <KpiCard
          icon={CloudRain}
          label="Perubahan Titik Panas (DoD)"
          value={latest?.hotspotDodChange}
          digits={0}
          hint={kpiHint}
          tone="warning"
        />
      </div>

      <div className="fs-gold-tabs" role="tablist" aria-label="Bagian dashboard">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`fs-gold-tab ${activeTab === tab.id ? 'is-active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'dashboard' && (
        <div className="fs-gold-grid">
          <section className="fs-gold-panel fs-gold-panel--wide">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">{isProvince ? 'PROVINSI' : 'NASIONAL'}</span>
                <h2>
                  Tren Harian PM2.5, AQI, dan Titik Panas ·{' '}
                  {data.trend?.length ?? data.nationalTrend.length} hari
                </h2>
                <p className="fs-gold-panel__sub">
                  {isProvince ? `Data ${filters.province}` : 'Data nasional'} · rata-rata
                  PM2.5, AQI maksimum, dan jumlah titik panas per hari.
                </p>
              </div>
              <span className="fs-gold-panel__meta">
                {formatPeriod(filters.from, filters.to)}
              </span>
            </div>
            <NationalTrendChart rows={data.trend || data.nationalTrend} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--third">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">RISIKO</span>
                <h2>Distribusi Tingkat Risiko Provinsi</h2>
                <p className="fs-gold-panel__sub">
                  Jumlah provinsi per tingkat risiko pada tanggal acuan.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <RiskLevelDonut rows={data.riskDistribution} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">PROVINSI</span>
                <h2>10 Provinsi Skor Risiko Komposit Tertinggi</h2>
                <p className="fs-gold-panel__sub">
                  Skor 0–100 gabungan risiko kebakaran dan risiko kualitas udara.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <TopRiskProvinces
              rows={data.provinceRiskLatest}
              onSelectProvince={handleSelectProvince}
            />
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
                  Titik panas per tanggal/run, dipecah per intensitas.
                </p>
              </div>
            </div>
            <HotspotTimeline rows={data.hotspotSummary?.byDate || []} />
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

      {activeTab === 'risiko' && (
        <div className="fs-gold-grid">
          <section className="fs-gold-panel fs-gold-panel--full">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">MATRIKS</span>
                <h2>Matriks Skor Risiko Komposit per Provinsi per Tanggal</h2>
                <p className="fs-gold-panel__sub">
                  Warna mengikuti metrik terpilih; “—” berarti data tidak tersedia.
                </p>
              </div>
            </div>
            <ProvinceRiskHeatmap rows={data.provinceRiskHeatmap} />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">KOMPONEN</span>
                <h2>Komponen Risiko: Kebakaran vs Kualitas Udara</h2>
                <p className="fs-gold-panel__sub">
                  Skor 0–100 untuk 10 provinsi dengan risiko komposit tertinggi.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <RiskDecompositionChart
              rows={data.provinceRiskLatest}
              onSelectProvince={handleSelectProvince}
            />
          </section>

          <section className="fs-gold-panel fs-gold-panel--half">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">PERUBAHAN</span>
                <h2>Perubahan Skor Risiko dari Tanggal Sebelumnya</h2>
                <p className="fs-gold-panel__sub">
                  Provinsi dengan kenaikan dan penurunan risiko terbesar.
                </p>
              </div>
              <span className="fs-gold-panel__meta">
                {formatPeriod(filters.from, filters.to)}
              </span>
            </div>
            <TopMovers
              rows={data.provinceRiskHeatmap}
              onSelectProvince={handleSelectProvince}
            />
          </section>

          <section className="fs-gold-panel fs-gold-panel--full">
            <div className="fs-gold-panel__head">
              <div>
                <span className="fs-eyebrow">KUADRAN</span>
                <h2>Kuadran Risiko Kebakaran vs Risiko Kualitas Udara</h2>
                <p className="fs-gold-panel__sub">
                  Garis 50 memisahkan risiko rendah/tinggi; label kuadran menunjukkan
                  pemicu dominan.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{pointDateLabel}</span>
            </div>
            <RiskQuadrantScatter
              rows={data.provinceRiskLatest}
              onSelectProvince={handleSelectProvince}
            />
          </section>
        </div>
      )}

      {activeTab === 'udara' && (
        <div className="fs-gold-grid">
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
                <span className="fs-eyebrow">STATUS</span>
                <h2>Status Aktivitas Gunung Api</h2>
                <p className="fs-gold-panel__sub">
                  Level aktivitas terbaru dan tautan laporan MAGMA.
                </p>
              </div>
              <span className="fs-gold-panel__meta">{volcanoItems.length} gunung</span>
            </div>
            <VolcanoList items={volcanoItems} />
          </section>
        </div>
      )}
    </div>
  );
}
