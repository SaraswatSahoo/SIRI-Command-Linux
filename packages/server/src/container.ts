import Anthropic from '@anthropic-ai/sdk';
import type { AppConfig } from './config.js';
import { openDatabase, type DB } from './db.js';
import { EventBus } from './events.js';
import { SystemExec, type Exec } from './desktop/exec.js';
import { AppCatalog, type DesktopApp } from './desktop/apps.js';
import { Hyprland, describeWindow } from './desktop/hyprland.js';
import { ToolRegistry, ALL_TOOLS } from './tools/registry.js';
import type { ToolDef } from './tools/types.js';
import { MemoryStore } from './services/memory.js';
import { ReminderService } from './services/reminders.js';
import { RoutineStore } from './services/routines.js';
import { JobRunner } from './services/jobs.js';
import { Notifier } from './services/notifier.js';
import { HistoryStore } from './services/history.js';
import { CommandService } from './services/commands.js';
import { BatteryMonitor } from './services/monitors.js';
import { MetricsBroadcaster, readBattery } from './services/metrics.js';
import { Agent, type CreateMessage } from './agent/agent.js';
import { createLogger } from './logger.js';

const log = createLogger('container');

export interface Services {
  config: AppConfig;
  db: DB;
  events: EventBus;
  exec: Exec;
  apps: AppCatalog;
  registry: ToolRegistry;
  memory: MemoryStore;
  reminders: ReminderService;
  routines: RoutineStore;
  jobs: JobRunner;
  history: HistoryStore;
  agent: Agent;
  commands: CommandService;
  battery: BatteryMonitor;
  metrics: MetricsBroadcaster;
  shutdown: () => void;
}

export interface ServiceOverrides {
  exec?: Exec;
  createMessage?: CreateMessage | null;
  probe?: () => Promise<unknown>;
  tools?: ToolDef[];
  scanApps?: () => DesktopApp[];
  environment?: () => Promise<{ activeWindow?: string | null; battery?: string | null }>;
}

/**
 * Builds a Claude client from the standard credential chain
 * (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile).
 * Returns null if nothing is configured, so the server still runs in offline mode.
 */
export function createClaude(model: string): { createMessage: CreateMessage; probe: () => Promise<unknown> } | null {
  let client: Anthropic;
  try {
    client = new Anthropic({ timeout: 120_000, maxRetries: 2 });
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'No Claude credentials found; running with quick commands only');
    return null;
  }
  return {
    createMessage: (params) => client.beta.messages.create(params),
    probe: () => client.models.retrieve(model, undefined, { maxRetries: 0, timeout: 15_000 }),
  };
}

export function buildServices(config: AppConfig, overrides: ServiceOverrides = {}): Services {
  const db = openDatabase(config.DB_PATH);
  const events = new EventBus();
  const exec = overrides.exec ?? new SystemExec();
  const apps = new AppCatalog(exec, overrides.scanApps);
  const notifier = new Notifier(exec, events, config.ASSISTANT_NAME, config.NTFY_URL);
  const memory = new MemoryStore(db);
  const reminders = new ReminderService(db, notifier);
  const routines = new RoutineStore(db);
  routines.seedPresets();
  const jobs = new JobRunner(exec, notifier);
  const history = new HistoryStore(db);
  const registry = new ToolRegistry(overrides.tools ?? ALL_TOOLS, { config, exec });
  const hypr = new Hyprland(exec);

  const environment =
    overrides.environment ??
    (async () => {
      const w = hypr.available() ? await hypr.activeWindow().catch(() => null) : null;
      const b = readBattery();
      return {
        activeWindow: w ? describeWindow(w) : null,
        battery: b ? `${b.percent}%${b.charging ? ', charging' : b.full ? ', full' : ', on battery'}` : null,
      };
    });

  const agent = new Agent({
    config,
    registry,
    memory,
    routines,
    ...(overrides.createMessage === undefined
      ? (createClaude(config.CLAUDE_MODEL) ?? { createMessage: null })
      : { createMessage: overrides.createMessage, probe: overrides.probe }),
    environment,
    toolContext: (sessionId) => ({ exec, apps, config, memory, reminders, routines, jobs, events, sessionId }),
  });

  const commands = new CommandService(agent, history, events, config.ASSISTANT_NAME);
  const battery = new BatteryMonitor(notifier);
  const metrics = new MetricsBroadcaster(events);

  return {
    config,
    db,
    events,
    exec,
    apps,
    registry,
    memory,
    reminders,
    routines,
    jobs,
    history,
    agent,
    commands,
    battery,
    metrics,
    shutdown: () => {
      reminders.stop();
      battery.stop();
      metrics.setWatching(false);
      try {
        db.close();
      } catch {
        /* already closed */
      }
    },
  };
}
