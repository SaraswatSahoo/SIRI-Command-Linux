import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { WorkflowEngine } from './workflow-engine.js';
// Note: execution requires access to the plugin manager to call other plugins' actions.
// We can use a callback injected by the manager or an event bus.
// For simplicity, we assume execute is handled by the manager delegating back.

export class WorkflowPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'workflow-plugin',
    name: 'Workflows',
    version: '1.0.0',
    description: 'Execute sequences of plugin actions',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'workflow_execute', description: 'Execute a named workflow' },
    { name: 'workflow_list', description: 'List available workflows' }
  ];

  private engine!: WorkflowEngine;

  async initialize(context: PluginContext): Promise<void> {
    this.engine = new WorkflowEngine(context);
  }

  // A real implementation would need a reference to the global PluginManager to execute other actions.
  // Assuming 'params.executor' is passed down or we return a structured instruction.
  // Here we just return the steps and let the caller orchestrate it for now.
  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    try {
      switch (action) {
        case 'workflow_list': return { success: true, data: this.engine.listWorkflows() };
        case 'workflow_execute': 
          // Just return the workflow steps, the main manager can execute them
          const w = this.engine.listWorkflows().find(w => w.id === params.id);
          if (!w) throw new Error('Workflow not found');
          return { success: true, data: w.steps };
        default: return { success: false, error: 'Unknown action' };
      }
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async healthCheck(): Promise<PluginHealthStatus> {
    return { status: 'healthy' };
  }

  async shutdown(): Promise<void> {}
}
