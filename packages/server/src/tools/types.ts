import type { z } from 'zod';
import type { Exec } from '../desktop/exec.js';
import type { AppCatalog } from '../desktop/apps.js';
import type { AppConfig } from '../config.js';
import type { MemoryStore } from '../services/memory.js';
import type { ReminderService } from '../services/reminders.js';
import type { RoutineStore } from '../services/routines.js';
import type { JobRunner } from '../services/jobs.js';
import type { EventBus } from '../events.js';
import type { ActionRecord } from '@siri-command/shared';

export type Risk = 'safe' | 'confirm';

export interface ToolImage {
  mediaType: 'image/jpeg' | 'image/png';
  base64: string;
}

export interface ToolOutput {
  text: string;
  images?: ToolImage[];
}

export interface ToolContext {
  exec: Exec;
  apps: AppCatalog;
  config: AppConfig;
  memory: MemoryStore;
  reminders: ReminderService;
  routines: RoutineStore;
  jobs: JobRunner;
  events: EventBus;
  sessionId: string;
  /** Optional services (absent in some tests). */
  schedules?: import('../services/schedules.js').ScheduleStore;
  history?: import('../services/history.js').HistoryStore;
  notifier?: import('../services/notifier.js').Notifier;
  activity?: import('../services/activity.js').ActivityStore;
  /** Runs another tool (used by routines). Confirmation rules still apply to the caller. */
  runTool: (name: string, input: unknown) => Promise<ActionRecord & { text: string }>;
  /** Null if `input` is valid for tool `name`, otherwise a readable problem. */
  validateToolInput: (name: string, input: unknown) => string | null;
}

export interface RiskContext {
  /** Risk of calling another tool with an input (unknown tool or invalid input counts as 'confirm'). */
  riskOf: (name: string, input: unknown) => Risk;
  routines: RoutineStore;
}

export interface ToolDef<S extends z.ZodType = z.ZodType> {
  name: string;
  /** Used to group tools in the dashboard. */
  group: string;
  description: string;
  input: S;
  /** 'confirm' means the user must say yes before it runs. */
  risk: Risk | ((input: z.output<S>, ctx: RiskContext) => Risk);
  /** Plain-English sentence describing what this call will do (used when asking for confirmation). */
  describe?: (input: z.output<S>) => string;
  /** Hide the tool when its integration isn't set up (e.g. Home Assistant). Evaluated once at startup. */
  available?: (ctx: Pick<ToolContext, 'config' | 'exec'>) => boolean;
  run: (input: z.output<S>, ctx: ToolContext) => Promise<string | ToolOutput>;
}

/** An error whose message is safe and useful to show the user / the model. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

/** Helper that keeps the input type inferred from the schema. */
export function defineTool<S extends z.ZodType>(def: ToolDef<S>): ToolDef<S> {
  return def;
}
