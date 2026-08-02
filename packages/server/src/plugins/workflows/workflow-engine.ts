import type { PluginContext } from '../../core/interfaces/plugin.js';
import { PRESET_WORKFLOWS, Workflow } from './presets.js';

export class WorkflowEngine {
  private workflows: Map<string, Workflow> = new Map();

  constructor(private context: PluginContext) {
    for (const w of PRESET_WORKFLOWS) {
      this.workflows.set(w.id, w);
    }
  }

  async executeWorkflow(id: string, executeAction: (action: string, params: Record<string, unknown>) => Promise<any>): Promise<void> {
    const workflow = this.workflows.get(id);
    if (!workflow) throw new Error(`Workflow ${id} not found`);

    for (const step of workflow.steps) {
      this.context.logger.info(`Executing step: ${step.action}`);
      await executeAction(step.action, step.params);
      if (step.delay) {
        await new Promise(r => setTimeout(r, step.delay));
      }
    }
  }

  listWorkflows(): Workflow[] {
    return Array.from(this.workflows.values());
  }
}
