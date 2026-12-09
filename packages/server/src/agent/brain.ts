import type { ActionRecord, PendingConfirmationInfo } from '@siri-command/shared';
import type { AgentInput, AgentResult } from './agent.js';

/** What the rest of the server needs from an assistant backend (API agent or Claude Code). */
export interface Brain {
  readonly backend: 'api' | 'claude-code';
  readonly llmConfigured: boolean;
  readonly llmProblem: string | null;
  checkConnection(): Promise<string | null>;
  handle(input: AgentInput): Promise<AgentResult>;
  reset(sessionId: string): void;
  pendingFor(sessionId: string): PendingConfirmationInfo | null;
  runToolDirect(sessionId: string, name: string, input: unknown, onAction?: (a: ActionRecord) => void): Promise<AgentResult>;
  shutdown?(): void;
}
