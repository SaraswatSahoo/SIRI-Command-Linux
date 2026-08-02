import React from 'react';
import { GitMerge, Plus, Play, MoreVertical, Loader2 } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';

export default function WorkflowsPage() {
  const queryClient = useQueryClient();
  const { data: workflows, isLoading } = useQuery<any>({ 
    queryKey: ['workflows'], 
    queryFn: api.getWorkflows 
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteWorkflow(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workflows'] })
  });

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-gray-800">Automated Workflows</h2>
        <button className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors shadow-sm">
          <Plus size={16} /> Create Workflow
        </button>
      </div>

      {isLoading ? (
        <div className="flex justify-center p-12"><Loader2 className="animate-spin text-blue-500" size={32} /></div>
      ) : workflows?.length === 0 ? (
        <div className="text-center p-12 glass-card rounded-2xl text-gray-500">
          No workflows found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {workflows?.map((workflow: any) => (
            <div key={workflow.id} className="glass-card glass-card-hover rounded-2xl p-6 group">
              <div className="flex justify-between items-start mb-4">
                <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
                  <GitMerge size={24} />
                </div>
                <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button className="p-2 text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors">
                    <Play size={18} />
                  </button>
                  <button 
                    onClick={() => deleteMutation.mutate(workflow.id)}
                    className="p-2 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                  >
                    <MoreVertical size={18} />
                  </button>
                </div>
              </div>
              <h3 className="text-lg font-semibold">{workflow.name}</h3>
              <p className="text-sm text-gray-500 mb-6 line-clamp-2 h-10">{workflow.description}</p>
              
              <div className="space-y-4 pt-4 border-t border-gray-100">
                <div>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Triggers</p>
                  <div className="flex flex-wrap gap-2">
                    {workflow.triggers_json?.map((trigger: string, i: number) => (
                      <span key={i} className="px-2 py-1 bg-gray-50 rounded-md text-xs text-gray-600 border border-gray-100">
                        "{trigger}"
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Actions ({workflow.steps_json?.length || 0})</p>
                  <div className="flex items-center gap-1">
                    {workflow.steps_json?.map((step: any, i: number) => (
                      <React.Fragment key={i}>
                        <span className="w-2 h-2 rounded-full bg-purple-400" title={step.action}></span>
                        {i < (workflow.steps_json?.length || 0) - 1 && <span className="w-4 h-px bg-gray-200"></span>}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
