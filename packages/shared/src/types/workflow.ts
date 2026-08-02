// ============================================
// Workflow Types
// ============================================

export interface Workflow {
  id: string;
  name: string;
  description: string;
  triggers: string[];
  steps: WorkflowStep[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStep {
  id: string;
  plugin: string;
  action: string;
  params: Record<string, unknown>;
  delay?: number;
  condition?: string;
  onError: 'stop' | 'continue' | 'retry';
  maxRetries?: number;
}

export interface WorkflowExecution {
  id: string;
  workflowId: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  currentStep: number;
  totalSteps: number;
  startedAt: string;
  completedAt: string | null;
  results: WorkflowStepResult[];
}

export interface WorkflowStepResult {
  stepId: string;
  status: 'success' | 'error' | 'skipped';
  result?: unknown;
  error?: string;
  executionTimeMs: number;
}
