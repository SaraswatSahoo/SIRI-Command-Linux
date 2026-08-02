import React from 'react';
import { Activity, Cpu, HardDrive, Zap, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';

export default function MonitoringPage() {
  const { data: metrics, isLoading } = useQuery<any>({ 
    queryKey: ['system-metrics'], 
    queryFn: api.getMetrics,
    refetchInterval: 5000 // poll every 5s
  });

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-gray-800">System Monitoring</h2>
        <div className="flex items-center gap-2 text-sm text-emerald-600 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-100">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          Live Updates
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center p-12"><Loader2 className="animate-spin text-blue-500" size={32} /></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="glass-card rounded-2xl p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="p-2.5 bg-blue-50 text-blue-600 rounded-lg">
                <Cpu size={20} />
              </div>
              <h3 className="text-lg font-semibold">CPU Performance</h3>
            </div>
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-gray-500">Current Load</span>
                  <span className="font-medium">{metrics?.cpu?.currentLoad.toFixed(1)}%</span>
                </div>
                <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full transition-all duration-500" style={{ width: `${metrics?.cpu?.currentLoad}%` }}></div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-gray-50">
                <div>
                  <p className="text-xs text-gray-500 mb-1">Cores</p>
                  <p className="font-medium text-gray-900">{metrics?.cpu?.cpus?.length || 'Unknown'}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="glass-card rounded-2xl p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="p-2.5 bg-purple-50 text-purple-600 rounded-lg">
                <Zap size={20} />
              </div>
              <h3 className="text-lg font-semibold">Memory Usage</h3>
            </div>
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-gray-500">Active Memory</span>
                  <span className="font-medium">
                    {metrics?.memory ? ((metrics.memory.active / metrics.memory.total) * 100).toFixed(1) : 0}%
                  </span>
                </div>
                <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-purple-500 rounded-full transition-all duration-500" style={{ width: `${metrics?.memory ? ((metrics.memory.active / metrics.memory.total) * 100) : 0}%` }}></div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-gray-50">
                <div>
                  <p className="text-xs text-gray-500 mb-1">Used</p>
                  <p className="font-medium text-gray-900">
                    {metrics?.memory ? (metrics.memory.active / 1024 / 1024 / 1024).toFixed(1) : 0} GB
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">Total</p>
                  <p className="font-medium text-gray-900">
                    {metrics?.memory ? (metrics.memory.total / 1024 / 1024 / 1024).toFixed(1) : 0} GB
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
