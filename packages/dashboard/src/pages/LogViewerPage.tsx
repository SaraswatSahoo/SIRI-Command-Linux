import React, { useState } from 'react';
import { Terminal, RefreshCw, AlertTriangle, AlertOctagon, Info, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';

export default function LogViewerPage() {
  const [filter, setFilter] = useState<'all' | 'errors' | 'warnings'>('all');

  const { data: logs, isLoading, refetch, isRefetching } = useQuery<any[]>({
    queryKey: ['logs'],
    queryFn: api.getLogs,
    refetchInterval: 5000,
  });

  const filteredLogs = (logs || []).filter((log: any) => {
    if (filter === 'errors') return log.level === 'ERROR' || log.level === 'ERR';
    if (filter === 'warnings') return log.level === 'WARN' || log.level === 'WARNING';
    return true;
  });

  return (
    <div className="h-full flex flex-col space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Terminal className="text-gray-600" size={22} />
          <h2 className="text-xl font-bold text-gray-800">System Logs & Audit Trail</h2>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isRefetching}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-medium text-gray-600 hover:bg-gray-50 shadow-sm transition-colors"
        >
          <RefreshCw size={14} className={isRefetching ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="flex-1 glass-card rounded-2xl p-4 bg-gray-950 font-mono text-sm overflow-hidden flex flex-col shadow-inner border border-gray-800">
        <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-800">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1 rounded text-xs transition-colors ${
                filter === 'all' ? 'bg-gray-800 text-white font-medium' : 'text-gray-400 hover:bg-gray-900'
              }`}
            >
              All Logs
            </button>
            <button
              onClick={() => setFilter('errors')}
              className={`px-3 py-1 rounded text-xs border transition-colors ${
                filter === 'errors'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/50 font-medium'
                  : 'text-rose-400/70 border-rose-500/20 hover:bg-rose-500/10'
              }`}
            >
              Errors Only
            </button>
            <button
              onClick={() => setFilter('warnings')}
              className={`px-3 py-1 rounded text-xs border transition-colors ${
                filter === 'warnings'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-medium'
                  : 'text-amber-400/70 border-amber-500/20 hover:bg-amber-500/10'
              }`}
            >
              Warnings Only
            </button>
          </div>
          <span className="text-xs text-gray-500">Showing {filteredLogs.length} entries</span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 p-1 text-xs">
          {isLoading ? (
            <div className="flex justify-center items-center h-32 text-gray-500 gap-2">
              <Loader2 className="animate-spin" size={18} /> Loading system logs...
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="text-gray-500 text-center py-12">No logs matching filter</div>
          ) : (
            filteredLogs.map((log: any, index: number) => {
              const level = log.level || 'INFO';
              const isError = level === 'ERROR' || level === 'ERR';
              const isWarn = level === 'WARN' || level === 'WARNING';
              const isOk = level === 'OK' || level === 'SUCCESS';

              return (
                <div key={index} className="flex items-start gap-3 hover:bg-gray-900/50 p-1.5 rounded transition-colors">
                  <span className="text-gray-500 shrink-0 font-sans text-[11px]">
                    {log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : new Date().toLocaleTimeString()}
                  </span>
                  <span
                    className={`font-semibold shrink-0 w-16 px-1.5 py-0.5 rounded text-[10px] text-center ${
                      isError
                        ? 'bg-rose-950 text-rose-400 border border-rose-800/50'
                        : isWarn
                        ? 'bg-amber-950 text-amber-400 border border-amber-800/50'
                        : isOk
                        ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/50'
                        : 'bg-blue-950 text-blue-400 border border-blue-800/50'
                    }`}
                  >
                    [{level}]
                  </span>
                  <span className={`flex-1 break-all ${isError ? 'text-rose-300' : isWarn ? 'text-amber-300' : 'text-gray-300'}`}>
                    {log.action || log.message || JSON.stringify(log.details_json || log)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
