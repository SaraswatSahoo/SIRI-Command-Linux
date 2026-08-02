import React from 'react';
import { Search, Filter, Play, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { formatDistanceToNow } from 'date-fns';

export default function HistoryPage() {
  const queryClient = useQueryClient();
  const { data: history, isLoading } = useQuery<any>({ 
    queryKey: ['history'], 
    queryFn: api.getHistory 
  });

  const replayMutation = useMutation({
    mutationFn: api.replayCommand,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['history'] });
    }
  });

  return (
    <div className="glass-card rounded-2xl h-full flex flex-col">
      <div className="p-4 border-b border-gray-100 flex items-center justify-between">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input 
            type="text" 
            placeholder="Filter history..." 
            className="pl-9 pr-4 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <button className="flex items-center gap-2 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 rounded-lg border border-gray-200">
          <Filter size={16} /> Filter
        </button>
      </div>
      
      <div className="flex-1 overflow-auto p-4">
        {isLoading ? (
          <div className="flex justify-center p-12">
            <Loader2 className="animate-spin text-blue-500" size={32} />
          </div>
        ) : history?.length === 0 ? (
          <div className="text-center p-12 text-gray-500">
            No command history found.
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-gray-500 border-b border-gray-100">
              <tr>
                <th className="pb-3 font-medium">Command</th>
                <th className="pb-3 font-medium">Source</th>
                <th className="pb-3 font-medium">Status</th>
                <th className="pb-3 font-medium">Duration</th>
                <th className="pb-3 font-medium">Time</th>
                <th className="pb-3 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {history?.map((item: any) => (
                <tr key={item.id} className="hover:bg-gray-50/50 group transition-colors">
                  <td className="py-3 font-medium text-gray-800">{item.command}</td>
                  <td className="py-3 text-gray-500">{item.source}</td>
                  <td className="py-3">
                    <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border ${item.status === 'success' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : 'bg-rose-50 text-rose-700 border-rose-100'}`}>
                      {item.status === 'success' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                      <span className="capitalize">{item.status}</span>
                    </span>
                  </td>
                  <td className="py-3 text-gray-500">{item.execution_time_ms ? `${item.execution_time_ms}ms` : '-'}</td>
                  <td className="py-3 text-gray-500">
                    {item.created_at ? formatDistanceToNow(new Date(item.created_at), { addSuffix: true }) : ''}
                  </td>
                  <td className="py-3 text-right">
                    <button 
                      onClick={() => replayMutation.mutate(item.id)}
                      disabled={replayMutation.isPending}
                      className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded opacity-0 group-hover:opacity-100 transition-all disabled:opacity-50"
                      title="Replay Command"
                    >
                      {replayMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
