import React from 'react';
import { Play, Edit2, Zap, ListTree } from 'lucide-react';
import { GlassCard } from '../shared/GlassCard';

interface WorkflowCardProps {
  workflow: {
    id: string;
    name: string;
    description: string;
    triggers: string[];
    steps: any[];
  };
  onExecute: (id: string) => void;
  onEdit: (id: string) => void;
}

export function WorkflowCard({ workflow, onExecute, onEdit }: WorkflowCardProps) {
  return (
    <GlassCard className="flex flex-col h-full">
      <div className="flex items-start justify-between mb-4">
        <div>
          <h3 className="font-semibold text-slate-800 flex items-center gap-2">
            <Zap className="w-5 h-5 text-amber-500" />
            {workflow.name}
          </h3>
          <p className="text-sm text-slate-500 mt-1 line-clamp-2">{workflow.description}</p>
        </div>
      </div>

      <div className="flex-1">
        <div className="flex flex-wrap gap-1.5 mb-4">
          {workflow.triggers.slice(0, 3).map((trigger, i) => (
            <span key={i} className="px-2 py-1 bg-blue-50 text-blue-700 rounded-md text-xs font-medium border border-blue-100">
              "{trigger}"
            </span>
          ))}
          {workflow.triggers.length > 3 && (
            <span className="px-2 py-1 bg-slate-50 text-slate-500 rounded-md text-xs font-medium border border-slate-100">
              +{workflow.triggers.length - 3} more
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 mb-6">
          <ListTree className="w-4 h-4" />
          <span>{workflow.steps.length} steps configured</span>
        </div>
      </div>

      <div className="flex items-center gap-2 mt-auto pt-4 border-t border-slate-100">
        <button
          onClick={() => onExecute(workflow.id)}
          className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl transition-colors"
        >
          <Play className="w-4 h-4" />
          Execute
        </button>
        <button
          onClick={() => onEdit(workflow.id)}
          className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors border border-slate-200"
        >
          <Edit2 className="w-4 h-4" />
        </button>
      </div>
    </GlassCard>
  );
}
