import React, { useState } from 'react';
import { Settings2, ChevronDown, ChevronUp, Power } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';
import { clsx } from 'clsx';

interface PluginCardProps {
  plugin: {
    id: string;
    name: string;
    description: string;
    version: string;
    enabled: boolean;
    health: 'healthy' | 'degraded' | 'error';
    capabilities: string[];
  };
  onToggle: (id: string, enabled: boolean) => void;
}

export function PluginCard({ plugin, onToggle }: PluginCardProps) {
  const [expanded, setExpanded] = useState(false);

  const healthColors = {
    healthy: 'bg-emerald-500',
    degraded: 'bg-amber-500',
    error: 'bg-rose-500',
  };

  return (
    <GlassCard className="transition-all duration-300">
      <div className="flex items-start justify-between">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl">
            <Settings2 className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-slate-800">{plugin.name}</h3>
              <span className="text-xs px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded font-mono">v{plugin.version}</span>
              <div className="relative flex h-2 w-2 ml-1" title={`Health: ${plugin.health}`}>
                <span className={clsx("absolute inline-flex h-full w-full rounded-full opacity-75", healthColors[plugin.health], plugin.health === 'healthy' && 'animate-ping')} />
                <span className={clsx("relative inline-flex rounded-full h-2 w-2", healthColors[plugin.health])} />
              </div>
            </div>
            <p className="text-sm text-slate-500 mt-1 line-clamp-2">{plugin.description}</p>
          </div>
        </div>
        
        <button
          onClick={() => onToggle(plugin.id, !plugin.enabled)}
          className={clsx(
            "relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2",
            plugin.enabled ? "bg-blue-600" : "bg-slate-200"
          )}
        >
          <span className={clsx("pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out", plugin.enabled ? "translate-x-5" : "translate-x-0")} />
        </button>
      </div>

      <div className="mt-4 pt-4 border-t border-slate-100">
        <button 
          onClick={() => setExpanded(!expanded)}
          className="flex items-center justify-between w-full text-sm text-slate-600 hover:text-slate-900 transition-colors"
        >
          <span className="flex items-center gap-2">
            Capabilities
            <span className="px-2 py-0.5 bg-slate-100 rounded-full text-xs font-medium">{plugin.capabilities.length}</span>
          </span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        
        {expanded && (
          <div className="mt-3 flex flex-wrap gap-2">
            {plugin.capabilities.map((cap, i) => (
              <span key={i} className="px-2.5 py-1 bg-slate-50 border border-slate-100 rounded-lg text-xs font-medium text-slate-600">
                {cap}
              </span>
            ))}
          </div>
        )}
      </div>
    </GlassCard>
  );
}
