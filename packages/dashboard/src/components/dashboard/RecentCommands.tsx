import React from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Terminal, Clock } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';
import { StatusBadge } from '../shared/StatusBadge';

interface RecentCommandsProps {
  commands: any[];
  onCommandClick?: (cmd: any) => void;
}

export function RecentCommands({ commands, onCommandClick }: RecentCommandsProps) {
  const recentCommands = commands.slice(0, 5);

  return (
    <GlassCard title="Recent Commands" icon={Terminal}>
      <div className="space-y-3">
        {recentCommands.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-4">No recent commands</p>
        ) : (
          recentCommands.map((cmd) => (
            <div 
              key={cmd.id} 
              onClick={() => onCommandClick?.(cmd)}
              className="group flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 cursor-pointer transition-colors border border-transparent hover:border-slate-100"
            >
              <div className="flex items-center gap-3 truncate pr-4">
                <StatusBadge status={cmd.status} />
                <span className="text-sm font-medium text-slate-700 truncate">{cmd.command}</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-400 flex-shrink-0">
                {cmd.duration && (
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {cmd.duration}ms
                  </span>
                )}
                <span>{cmd.timestamp ? formatDistanceToNow(new Date(cmd.timestamp), { addSuffix: true }) : 'just now'}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </GlassCard>
  );
}
