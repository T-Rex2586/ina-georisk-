import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useGoldDashboard } from '../hooks/useGoldDashboard';
import GoldFilterBar, { formatPeriod } from '../components/dashboard/GoldFilterBar';
import DataExplorer from '../components/dashboard/DataExplorer';
import MetricGlossary from '../components/dashboard/MetricGlossary';

export default function DashboardDataPage() {
  const { data, source, loading, error, filters, setFilters, reload } = useGoldDashboard();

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
            <strong>Gagal memuat data</strong>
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

  return (
    <div className="fs-dash-home">
      {source !== 'live' && (
        <p className="fs-dash-alert">
          Mode snapshot: data Gold terakhir{' '}
          {formatPeriod(data.meta.dateRange.min, data.meta.dateRange.max)}.
        </p>
      )}

      <div className="fs-dash-filters">
        <GoldFilterBar
          meta={data.meta}
          filters={filters}
          setFilters={setFilters}
          source={source}
          loading={loading}
          onRefresh={reload}
        />
        <MetricGlossary />
      </div>

      <DataExplorer
        riskRows={data.provinceRiskHeatmap}
        riskLatest={data.provinceRiskLatest}
        airRows={data.airDetail || data.pollutantsDaily}
        airLatest={data.pollutants}
        volcanoItems={data.volcanoItems}
        hotspots={data.hotspots || []}
      />
    </div>
  );
}
