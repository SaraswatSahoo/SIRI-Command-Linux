import React from 'react';
import { Cpu, MemoryStick, HardDrive, Battery } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';
import { MetricSparkline } from '../shared/MetricSparkline';
import { AnimatedCounter } from '../shared/AnimatedCounter';

interface MetricsSummaryProps {
  metricsHistory: any[];
  currentMetrics: any;
}

export function MetricsSummary({ metricsHistory, currentMetrics }: MetricsSummaryProps) {
  const getHistoryData = (key: string) => metricsHistory.map(m => m[key] || 0);

  const cards = [
    { id: 'cpu', label: 'CPU Usage', icon: Cpu, color: '#3b82f6', value: currentMetrics?.cpu || 0, data: getHistoryData('cpu') },
    { id: 'ram', label: 'RAM Usage', icon: MemoryStick, color: '#a855f7', value: currentMetrics?.ram || 0, data: getHistoryData('ram') },
    { id: 'disk', label: 'Disk I/O', icon: HardDrive, color: '#f59e0b', value: currentMetrics?.disk || 0, data: getHistoryData('disk') },
    { id: 'battery', label: 'Battery', icon: Battery, color: '#10b981', value: currentMetrics?.battery || 100, data: getHistoryData('battery') },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <GlassCard key={card.id} className="!p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Icon className="w-4 h-4" style={{ color: card.color }} />
                <span className="text-sm font-medium text-slate-600">{card.label}</span>
              </div>
              <span className="text-lg font-bold text-slate-800">
                <AnimatedCounter value={card.value} suffix="%" />
              </span>
            </div>
            <div className="mt-2 -mx-2">
              <MetricSparkline data={card.data.length ? card.data : [0,0,0,0]} color={card.color} height={30} />
            </div>
          </GlassCard>
        );
      })}
    </div>
  );
}
