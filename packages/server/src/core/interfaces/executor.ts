import type { ExecutionResult } from '@siri-command/shared';
import type { AIExecutionStep } from '@siri-command/shared';

export interface ICommandExecutor {
  executeSteps(steps: AIExecutionStep[]): Promise<ExecutionResult[]>;
}
