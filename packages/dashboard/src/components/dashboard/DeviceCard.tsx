import React from 'react';
import { Monitor, Laptop, Battery, Cpu, MemoryStick } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';
import { clsx } from 'clsx';

interface DeviceCardProps {
  device: any;
  onClick?: () => void;
}

export function DeviceCard({ device, onClick }: DeviceCardProps) {
  const isLinux = device.os?.toLowerCase().includes('linux');
  const Icon = isLinux ? Monitor : Laptop;
  const isOnline = device.status === 'online';

  return (
    <GlassCard onClick={onClick} className="w-full">
      <div className="flex items-start justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-50 rounded-lg text-blue-600">
            <Icon className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-800 flex items-center gap-2">
              {device.hostname || 'Unknown Device'}
              <span className="relative flex h-2.5 w-2.5">
                {isOnline && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                )}
                <span className={clsx("relative inline-flex rounded-full h-2.5 w-2.5", isOnline ? "bg-emerald-500" : "bg-slate-400")}></span>
              </span>
            </h3>
            <p className="text-xs text-slate-500">{device.osVersion || device.os || 'Unknown OS'}</p>
          </div>
        </div>
      </div>
      
      <div className="grid grid-cols-3 gap-2 mt-4">
        <div className="flex flex-col items-center p-2 rounded-lg bg-slate-50/50">
          <Cpu className="w-4 h-4 text-blue-500 mb-1" />
          <span className="text-xs font-medium text-slate-700">{device.metrics?.cpu || 0}%</span>
        </div>
        <div className="flex flex-col items-center p-2 rounded-lg bg-slate-50/50">
          <MemoryStick className="w-4 h-4 text-purple-500 mb-1" />
          <span className="text-xs font-medium text-slate-700">{device.metrics?.ram || 0}%</span>
        </div>
        <div className="flex flex-col items-center p-2 rounded-lg bg-slate-50/50">
          <Battery className="w-4 h-4 text-emerald-500 mb-1" />
          <span className="text-xs font-medium text-slate-700">{device.metrics?.battery || 100}%</span>
        </div>
      </div>
    </GlassCard>
  );
}
