// ============================================
// Command Types
// ============================================

export type CommandSource = 'siri' | 'dashboard' | 'api' | 'workflow' | 'macro';
export type CommandStatus = 'pending' | 'processing' | 'success' | 'error' | 'timeout' | 'cancelled';
export type TargetOS = 'windows' | 'linux' | 'auto';

export interface CommandRequest {
  command: string;
  source: CommandSource;
  targetOS?: TargetOS;
  deviceId?: string;
  context?: CommandContext;
}

export interface CommandContext {
  previousCommands?: string[];
  activeWindow?: string;
  activeWorkspace?: number;
  timeOfDay?: string;
  workflowId?: string;
}

export interface CommandResponse {
  id: string;
  status: CommandStatus;
  voiceResponse: string;
  result?: CommandResult;
  executionTimeMs: number;
  timestamp: string;
}

export interface CommandResult {
  success: boolean;
  data?: unknown;
  error?: string;
  logs?: string[];
  screenshot?: string;
}

export interface CommandHistoryEntry {
  id: string;
  command: string;
  source: CommandSource;
  targetOS: TargetOS;
  status: CommandStatus;
  voiceResponse: string;
  result: CommandResult | null;
  executionTimeMs: number;
  createdAt: string;
  completedAt: string | null;
}
