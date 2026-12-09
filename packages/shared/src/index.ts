/**
 * Types shared between the JARVIS server and the dashboard.
 * These describe the HTTP/WebSocket API contract.
 */

export const ASSISTANT_NAME = 'JARVIS';

export type CommandSource = 'siri' | 'voice' | 'dashboard' | 'api' | 'schedule';

export interface CommandRequest {
  /** What the user said or typed. */
  command: string;
  /** Conversation to continue. Defaults to one conversation per source. */
  sessionId?: string;
  source?: CommandSource;
  /**
   * Explicit answer to a pending confirmation (dashboard buttons).
   * When omitted, a spoken "yes"/"no" in `command` is used instead.
   */
  confirm?: boolean;
}

export type CommandStatus = 'success' | 'error' | 'awaiting_confirmation';

export interface ActionRecord {
  tool: string;
  input: Record<string, unknown>;
  ok: boolean;
  /** Short human-readable outcome. */
  summary: string;
  durationMs: number;
}

export interface PendingConfirmationInfo {
  /** What will happen if the user says yes, one line per action. */
  actions: string[];
  expiresAt: string;
}

export interface CommandResponse {
  id: string;
  sessionId: string;
  status: CommandStatus;
  /** Text to speak / show to the user. Plain text, no markdown. */
  reply: string;
  /** Alias of `reply`, kept for Apple Shortcuts set up against v1. */
  voiceResponse: string;
  awaitingConfirmation: boolean;
  confirmation?: PendingConfirmationInfo;
  actions: ActionRecord[];
  /** 'claude' when the model handled it, 'offline' when quick rules did. */
  handledBy: 'claude' | 'offline' | 'none';
  executionTimeMs: number;
  timestamp: string;
}

export interface HistoryEntry {
  id: string;
  sessionId: string;
  source: CommandSource;
  command: string;
  reply: string;
  status: CommandStatus;
  handledBy: CommandResponse['handledBy'];
  actions: ActionRecord[];
  executionTimeMs: number;
  createdAt: string;
}

export type ToolRisk = 'safe' | 'confirm' | 'depends';

export interface ToolInfo {
  name: string;
  group: string;
  description: string;
  risk: ToolRisk;
  enabled: boolean;
}

export interface RoutineStep {
  tool: string;
  input: Record<string, unknown>;
  /** Milliseconds to wait after this step. */
  delayMs?: number;
}

export interface Routine {
  id: string;
  name: string;
  description: string;
  triggers: string[];
  steps: RoutineStep[];
  createdAt: string;
  updatedAt: string;
}

export interface Memory {
  id: number;
  content: string;
  category: string;
  createdAt: string;
  updatedAt: string;
}

export interface Reminder {
  id: number;
  message: string;
  dueAt: string;
  createdAt: string;
  firedAt: string | null;
  cancelled: boolean;
}

export interface AuditEntry {
  id: number;
  timestamp: string;
  sessionId: string;
  tool: string;
  input: Record<string, unknown>;
  ok: boolean;
  summary: string;
  durationMs: number;
}

export interface SystemMetrics {
  cpu: number;
  memory: { total: number; used: number; percent: number };
  disk: { total: number; used: number; percent: number };
  temperature: number | null;
  battery: { percent: number; charging: boolean; present: boolean } | null;
  uptimeSeconds: number;
  timestamp: string;
}

export interface HealthResponse {
  status: 'ok';
  version: string;
  assistant: string;
  llm: { provider: 'anthropic' | 'claude-code'; model: string; configured: boolean; problem: string | null };
  uptimeSeconds: number;
}

/** Spoken announcements pushed to the voice client and dashboard. */
export interface Announcement {
  id: string;
  text: string;
  kind: 'reminder' | 'alert' | 'job' | 'info';
  timestamp: string;
}

export interface ServerToClientEvents {
  'command:started': (data: { id: string; sessionId: string; command: string; source: CommandSource }) => void;
  'command:action': (data: { id: string; action: ActionRecord }) => void;
  /** A tool is about to run (for live "what is it doing" indicators). */
  'command:tool': (data: { id: string; tool: string }) => void;
  'command:completed': (data: CommandResponse) => void;
  'assistant:announce': (data: Announcement) => void;
  'metrics:update': (data: SystemMetrics) => void;
}
