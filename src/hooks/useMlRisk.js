import { useCallback, useEffect, useState } from 'react';
import {
  fetchLatestRisks,
  fetchModelMeta,
  fetchRiskHistory,
  mlopsEnabled
} from '../services/riskService';

export function useMlRisk({ province = null, historyDays = 30 } = {}) {
  const [state, setState] = useState({
    enabled: mlopsEnabled,
    latest: null,
    meta: null,
    history: null,
    loading: mlopsEnabled,
    historyLoading: false,
    error: null
  });

  const loadOverview = useCallback(async () => {
    if (!mlopsEnabled) return;

    setState((previous) => ({ ...previous, loading: true, error: null }));
    const [latest, meta] = await Promise.all([fetchLatestRisks(), fetchModelMeta()]);
    setState((previous) => ({
      ...previous,
      latest,
      meta,
      loading: false,
      error: latest ? null : 'Endpoint prediksi ML belum tersedia.'
    }));
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const provinceName = province && province !== 'all' ? province : null;

  useEffect(() => {
    if (!mlopsEnabled || !provinceName) {
      setState((previous) => ({
        ...previous,
        history: null,
        historyLoading: false
      }));
      return undefined;
    }

    let active = true;
    setState((previous) => ({ ...previous, historyLoading: true }));

    fetchRiskHistory({ province: provinceName, days: historyDays }).then((history) => {
      if (!active) return;
      setState((previous) => ({
        ...previous,
        history,
        historyLoading: false
      }));
    });

    return () => {
      active = false;
    };
  }, [provinceName, historyDays]);

  return { ...state, reload: loadOverview };
}
