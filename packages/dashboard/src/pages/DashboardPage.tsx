import React from 'react';
import { Smartphone, Zap, CheckCircle2, Shield, Battery, Cpu, HardDrive, Monitor, Loader2, XCircle } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { formatDistanceToNow } from 'date-fns';

export default function DashboardPage() {
  const { data: sysInfo, isLoading: sysLoading } = useQuery<any>({ 
    queryKey: ['system-info'], 
    queryFn: api.getSystemInfo,
    refetchInterval: 5000 
  });
  
  const { data: history, isLoading: historyLoading } = useQuery<any>({ 
    queryKey: ['history'], 
    queryFn: api.getHistory 
  });
  
  const { data: devices, isLoading: devicesLoading } = useQuery<any>({ 
    queryKey: ['devices'], 
    queryFn: api.getDevices 
  });

  const getDeviceIcon = (os: string) => {
    if (os.toLowerCase().includes('ios')) return Smartphone;
    if (os.toLowerCase().includes('mac')) return Shield;
    return Monitor;
  };

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-800">Overview</h2>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'CPU Usage', value: sysInfo?.currentLoad ? `${sysInfo.currentLoad.currentLoad.toFixed(1)}%` : '...', icon: Cpu, color: 'text-blue-500' },
          { label: 'Memory', value: sysInfo?.mem ? `${((sysInfo.mem.active / 1024 / 1024 / 1024)).toFixed(1)} GB` : '...', icon: Zap, color: 'text-purple-500' },
          { label: 'Disk Space', value: sysInfo?.fsSize ? `${(sysInfo.fsSize[0]?.use || 0).toFixed(1)}% Used` : '...', icon: HardDrive, color: 'text-emerald-500' },
          { label: 'Battery', value: sysInfo?.battery?.hasBattery ? `${sysInfo.battery.percent}%` : 'N/A', icon: Battery, color: 'text-amber-500' },
        ].map((stat, i) => (
          <div key={i} className="glass-card glass-card-hover rounded-2xl p-5 flex items-center gap-4">
            <div className={`p-3 rounded-xl bg-gray-50 ${stat.color}`}>
              <stat.icon size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-gray-500">{stat.label}</p>
              <h4 className="text-xl font-bold text-gray-900">{stat.value}</h4>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 glass-card rounded-2xl p-6">
          <h3 className="text-lg font-semibold mb-4">Recent Activity</h3>
          <div className="space-y-4">
            {historyLoading ? (
              <div className="flex items-center justify-center p-8 text-gray-400"><Loader2 className="animate-spin" /></div>
            ) : history?.length === 0 ? (
              <div className="text-center p-8 text-gray-500">No recent activity</div>
            ) : (
              history?.slice(0, 5).map((item: any) => (
                <div key={item.id} className="flex items-center justify-between p-3 hover:bg-gray-50 rounded-xl transition-colors">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center ${item.status === 'success' ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600'}`}>
                      {item.status === 'success' ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                    </div>
                    <div>
                      <p className="font-medium text-sm text-gray-900">{item.command}</p>
                      <p className="text-xs text-gray-500">
                        {item.created_at ? formatDistanceToNow(new Date(item.created_at), { addSuffix: true }) : ''} via {item.source}
                      </p>
                    </div>
                  </div>
                  <span className={`text-xs font-mono px-2 py-1 rounded ${item.status === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                    {item.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-6">
          <h3 className="text-lg font-semibold mb-4">Connected Devices</h3>
          <div className="space-y-3">
            {devicesLoading ? (
              <div className="flex justify-center p-4"><Loader2 className="animate-spin text-gray-400" /></div>
            ) : devices?.length === 0 ? (
              <div className="text-sm text-gray-500 text-center">No devices registered</div>
            ) : (
              devices?.map((dev: any) => {
                const Icon = getDeviceIcon(dev.os);
                const isOnline = dev.status === 'online';
                return (
                  <div key={dev.id} className="border border-gray-100 rounded-xl p-4 flex items-center gap-4">
                    <Icon className="text-gray-400" size={24} />
                    <div>
                      <p className="font-medium text-sm text-gray-900">{dev.name}</p>
                      <p className={`text-xs flex items-center gap-1 ${isOnline ? 'text-emerald-500' : 'text-gray-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-gray-400'}`}></span> {isOnline ? 'Online' : 'Offline'}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
