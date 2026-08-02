import { create } from 'zustand';

interface MetricsStore {
  metrics: any | null;
  metricsHistory: any[];
  updateMetrics: (newMetrics: any) => void;
}

export const useMetricsStore = create<MetricsStore>((set) => ({
  metrics: null,
  metricsHistory: [],
  updateMetrics: (newMetrics) => set((state) => {
    const newHistory = [...state.metricsHistory, newMetrics];
    if (newHistory.length > 60) newHistory.shift();
    return { metrics: newMetrics, metricsHistory: newHistory };
  }),
}));
