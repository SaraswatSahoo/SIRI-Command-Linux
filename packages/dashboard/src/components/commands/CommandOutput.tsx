import React from 'react';
import { Terminal, Clock, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';
import { StatusBadge } from '../shared/StatusBadge';
import { clsx } from 'clsx';

interface CommandOutputProps {
  status: 'pending' | 'processing' | 'success' | 'error';
  command?: string;
  response?: string;
  logs?: string[];
  duration?: number;
  timestamp?: number;
}

export function CommandOutput({ status, command, response, logs = [], duration, timestamp }: CommandOutputProps) {
  if (status === 'pending' && !command) return null;

  return (
    <GlassCard className="w-full overflow-hidden">
      <div className="flex items-center justify-between mb-4 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <StatusBadge status={status} />
          {command && <span className="text-sm font-medium text-slate-700">"{command}"</span>}
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-500">
          {duration && (
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {duration}ms
            </span>
          )}
          {timestamp && <span>{new Date(timestamp).toLocaleTimeString()}</span>}
        </div>
      </div>

      {status === 'processing' && (
        <div className="flex flex-col items-center justify-center py-8 gap-4">
          <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
          <p className="text-sm text-slate-500">Executing command...</p>
        </div>
      )}

      {response && (
        <div className={clsx(
          "p-4 rounded-xl mb-4 text-sm font-medium",
          status === 'error' ? "bg-rose-50 text-rose-800" : "bg-blue-50 text-blue-800"
        )}>
          <div className="flex items-start gap-3">
            {status === 'error' ? <XCircle className="w-5 h-5 flex-shrink-0 mt-0.5" /> : <CheckCircle2 className="w-5 h-5 flex-shrink-0 mt-0.5" />}
            <p className="leading-relaxed">{response}</p>
          </div>
        </div>
      )}

      {logs.length > 0 && (
        <div className="bg-slate-900 rounded-xl overflow-hidden font-mono text-xs text-slate-300">
          <div className="flex items-center gap-2 px-4 py-2 bg-slate-800 border-b border-slate-700">
            <Terminal className="w-4 h-4 text-slate-400" />
            <span>Execution Logs</span>
          </div>
          <div className="p-4 max-h-64 overflow-y-auto">
            {logs.map((log, i) => (
              <div key={i} className="mb-1">{log}</div>
            ))}
          </div>
        </div>
      )}
    </GlassCard>
  );
}
