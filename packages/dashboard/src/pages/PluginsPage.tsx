import React from 'react';
import { Blocks, Search, Settings2, Power, Loader2, AlertCircle } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';

export default function PluginsPage() {
  const queryClient = useQueryClient();
  const { data: plugins, isLoading, error } = useQuery<any>({ 
    queryKey: ['plugins'], 
    queryFn: api.getPlugins 
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string, enabled: boolean }) => api.togglePlugin(id, enabled),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['plugins'] });
    }
  });

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-gray-800">Installed Plugins</h2>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input 
            type="text" 
            placeholder="Search plugins..." 
            className="pl-9 pr-4 py-2 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-64 shadow-sm"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center p-12">
          <Loader2 className="animate-spin text-blue-500" size={32} />
        </div>
      ) : error ? (
        <div className="p-4 bg-rose-50 text-rose-600 rounded-xl flex items-center gap-2">
          <AlertCircle size={20} /> Failed to load plugins.
        </div>
      ) : plugins?.length === 0 ? (
        <div className="text-center p-12 glass-card rounded-2xl text-gray-500">
          No plugins found.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {plugins?.map((plugin: any) => (
            <div key={plugin.id} className="glass-card rounded-2xl p-6 flex flex-col transition-all duration-200 hover:shadow-md">
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-4">
                  <div className={`p-3 rounded-xl ${plugin.enabled ? 'bg-indigo-50 text-indigo-600' : 'bg-gray-100 text-gray-400'}`}>
                    <Blocks size={24} />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                      {plugin.name}
                      <span className="text-xs font-mono font-normal px-2 py-0.5 bg-gray-100 text-gray-500 rounded">v{plugin.version || '1.0.0'}</span>
                    </h3>
                    <p className="text-sm text-gray-500 mt-0.5">{plugin.description}</p>
                  </div>
                </div>
              </div>
              
              <div className="flex-1 mt-4">
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Capabilities</h4>
                <div className="flex flex-wrap gap-2">
                  {plugin.capabilities?.map((cap: any) => (
                    <span key={cap.name} className="px-2.5 py-1 bg-gray-50 border border-gray-100 rounded-lg text-xs font-medium text-gray-600">
                      {cap.name}
                    </span>
                  ))}
                  {(!plugin.capabilities || plugin.capabilities.length === 0) && (
                    <span className="text-xs text-gray-400">No capabilities exported</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between pt-6 mt-4 border-t border-gray-100">
                <button className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-900 transition-colors">
                  <Settings2 size={16} /> Configure
                </button>
                <button 
                  onClick={() => toggleMutation.mutate({ id: plugin.id, enabled: !plugin.enabled })}
                  disabled={toggleMutation.isPending}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                    plugin.enabled 
                      ? 'bg-rose-50 text-rose-600 hover:bg-rose-100' 
                      : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                  } disabled:opacity-50`}
                >
                  {toggleMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Power size={16} />}
                  {plugin.enabled ? 'Disable' : 'Enable'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
