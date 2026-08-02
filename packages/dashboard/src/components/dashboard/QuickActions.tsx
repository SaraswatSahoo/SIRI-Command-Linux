import React from 'react';
import { Lock, Moon, Image as ImageIcon, Volume2, Volume1, VolumeX, Globe, TerminalSquare } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';

interface QuickActionsProps {
  onAction?: (action: string) => void;
}

export function QuickActions({ onAction }: QuickActionsProps) {
  const actions = [
    { id: 'lock', label: 'Lock', icon: Lock, color: 'text-rose-500', bg: 'bg-rose-50 hover:bg-rose-100' },
    { id: 'sleep', label: 'Sleep', icon: Moon, color: 'text-indigo-500', bg: 'bg-indigo-50 hover:bg-indigo-100' },
    { id: 'screenshot', label: 'Screenshot', icon: ImageIcon, color: 'text-emerald-500', bg: 'bg-emerald-50 hover:bg-emerald-100' },
    { id: 'volume-up', label: 'Vol Up', icon: Volume2, color: 'text-blue-500', bg: 'bg-blue-50 hover:bg-blue-100' },
    { id: 'volume-down', label: 'Vol Down', icon: Volume1, color: 'text-blue-500', bg: 'bg-blue-50 hover:bg-blue-100' },
    { id: 'mute', label: 'Mute', icon: VolumeX, color: 'text-amber-500', bg: 'bg-amber-50 hover:bg-amber-100' },
    { id: 'browser', label: 'Browser', icon: Globe, color: 'text-cyan-500', bg: 'bg-cyan-50 hover:bg-cyan-100' },
    { id: 'terminal', label: 'Terminal', icon: TerminalSquare, color: 'text-slate-700', bg: 'bg-slate-100 hover:bg-slate-200' },
  ];

  return (
    <GlassCard title="Quick Actions">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              onClick={() => onAction?.(action.id)}
              className={`flex flex-col items-center justify-center p-3 rounded-xl transition-all duration-200 ${action.bg}`}
            >
              <Icon className={`w-6 h-6 mb-2 ${action.color}`} />
              <span className="text-xs font-medium text-slate-700">{action.label}</span>
            </button>
          );
        })}
      </div>
    </GlassCard>
  );
}
