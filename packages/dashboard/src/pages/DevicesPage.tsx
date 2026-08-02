import React from 'react';
import { Smartphone, Laptop, Plus, Settings2, Monitor, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';

export default function DevicesPage() {
  const { data: devices, isLoading } = useQuery<any>({ 
    queryKey: ['devices'], 
    queryFn: api.getDevices 
  });

  const getDeviceIcon = (os: string) => {
    if (os.toLowerCase().includes('ios')) return Smartphone;
    if (os.toLowerCase().includes('mac')) return Laptop;
    return Monitor;
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-gray-800">Connected Devices</h2>
        <button className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors shadow-sm">
          <Plus size={16} /> Add Device
        </button>
      </div>

      {isLoading ? (
        <div className="flex justify-center p-12">
          <Loader2 className="animate-spin text-blue-500" size={32} />
        </div>
      ) : devices?.length === 0 ? (
        <div className="text-center p-12 glass-card rounded-2xl text-gray-500">
          No devices registered on this server.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {devices?.map((device: any) => {
            const Icon = getDeviceIcon(device.os);
            const isOnline = device.status === 'online';
            return (
              <div key={device.id} className="glass-card glass-card-hover rounded-2xl p-6">
                <div className="flex justify-between items-start mb-4">
                  <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
                    <Icon size={24} />
                  </div>
                  <button className="p-2 text-gray-400 hover:bg-gray-100 rounded-lg">
                    <Settings2 size={18} />
                  </button>
                </div>
                <h3 className="text-lg font-semibold">{device.name}</h3>
                <p className="text-sm text-gray-500 mb-4">{device.os} {device.os_version}</p>
                <p className="text-xs font-mono text-gray-400 mb-4">{device.ip_address}</p>
                
                <div className="flex items-center justify-between pt-4 border-t border-gray-100">
                  <span className={`flex items-center gap-2 text-sm font-medium ${isOnline ? 'text-emerald-600' : 'text-gray-500'}`}>
                    <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-gray-400'}`}></span>
                    {isOnline ? 'Online' : 'Offline'}
                  </span>
                  {/* Real battery data not in basic device info currently, could fetch individually */}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
