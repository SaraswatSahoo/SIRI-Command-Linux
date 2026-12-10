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
import { BatteryMonitor, DiskMonitor, DockerMonitor, ServiceMonitor } from './services/monitors.js';
import { ScheduleRunner, ScheduleStore } from './services/schedules.js';
import { Presence } from './services/presence.js';
import { ActivitySampler, ActivityStore } from './services/activity.js';
import { findProjects, type Project } from './tools/coding.js';
import { terminalCwd } from './tools/desktop.js';
import { MetricsBroadcaster, readBattery } from './services/metrics.js';
import { Agent, type CreateMessage } from './agent/agent.js';
import type { Brain } from './agent/brain.js';
import {
  ClaudeCodeAgent,
  claudeAuthStatus,
  claudeCodeWorkdir,
  findClaudeBinary,
  systemClaudeRunner,
  type ClaudeCodeRunner,
} from './agent/claude-code.js';
import { REPO_ROOT } from './config.js';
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
  notifier: Notifier;
  /** The active brain (Anthropic API agent or Claude Code). */
  agent: Brain;
  /** Set when the Claude Code backend is active (serves the MCP endpoint). */
  claudeCode: ClaudeCodeAgent | null;
  commands: CommandService;
  battery: BatteryMonitor;
  disk: DiskMonitor;
  servicesMonitor: ServiceMonitor;
  docker: DockerMonitor;
  schedules: ScheduleStore;
  scheduleRunner: ScheduleRunner;
  presence: Presence;
  activity: ActivityStore;
  activitySampler: ActivitySampler;
  metrics: MetricsBroadcaster;
  shutdown: () => void;
}

export interface ServiceOverrides {
  exec?: Exec;
  createMessage?: CreateMessage | null;
  probe?: () => Promise<unknown>;
  claudeRunner?: ClaudeCodeRunner | null;
  claudeAuthStatus?: () => Promise<{ loggedIn: boolean; authMethod?: string } | null>;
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

/** auto: the API when an API key is configured, otherwise Claude Code if it is installed. */
export function chooseBackend(config: AppConfig, overrides: ServiceOverrides = {}): 'api' | 'claude-code' {
  if (config.CLAUDE_BACKEND !== 'auto') return config.CLAUDE_BACKEND;
  if (overrides.claudeRunner !== undefined) return 'claude-code';
  if (overrides.createMessage !== undefined) return 'api';
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) return 'api';
  return findClaudeBinary(config.CLAUDE_CODE_PATH) ? 'claude-code' : 'api';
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
  const schedules = new ScheduleStore(db);
  schedules.seedPresets();
  const presence = new Presence(exec, config.BREAK_REMINDER_MINUTES);
  const jobs = new JobRunner(exec, notifier);
  const history = new HistoryStore(db);
  const activity = new ActivityStore(db);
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

  const backend = chooseBackend(config, overrides);
  const agentDeps = {
    config,
    registry,
    memory,
    routines,
    environment,
    toolContext: (sessionId: string) => ({ exec, apps, config, memory, reminders, routines, jobs, events, sessionId, schedules, history, notifier, activity }),
  };

  let agent: Brain;
  let claudeCode: ClaudeCodeAgent | null = null;
  if (backend === 'claude-code') {
    const binary = overrides.claudeRunner === undefined ? findClaudeBinary(config.CLAUDE_CODE_PATH) : null;
    const runner = overrides.claudeRunner !== undefined ? overrides.claudeRunner : binary ? systemClaudeRunner(binary, claudeCodeWorkdir(REPO_ROOT)) : null;
    const host = ['0.0.0.0', '::', ''].includes(config.HOST) ? '127.0.0.1' : config.HOST;
    claudeCode = new ClaudeCodeAgent({
      config,
      registry,
      routines,
      tools: new Agent({ ...agentDeps, createMessage: null }),
      runner,
      mcpBaseUrl: `http://${host.includes(':') ? `[${host}]` : host}:${config.SERVER_PORT}`,
      authStatus: overrides.claudeAuthStatus ?? claudeAuthStatus(binary),
    });
    agent = claudeCode;
    log.info({ binary: binary ?? (runner ? 'test runner' : 'not found') }, 'Using Claude Code (your Claude subscription) as the brain');
  } else {
    agent = new Agent({
      ...agentDeps,
      ...(overrides.createMessage === undefined
        ? (createClaude(config.CLAUDE_MODEL) ?? { createMessage: null })
        : { createMessage: overrides.createMessage, probe: overrides.probe }),
    });
  }

  const commands = new CommandService(agent, history, events, config.ASSISTANT_NAME);
  const battery = new BatteryMonitor(notifier);
  const disk = new DiskMonitor(notifier);
  const servicesMonitor = new ServiceMonitor(notifier, exec);
  const docker = new DockerMonitor(notifier);
  const scheduleRunner = new ScheduleRunner(schedules, async (s) => {
    const res = await commands.process({ command: s.prompt, sessionId: `schedule-${s.id}` }, 'schedule');
    if (res.reply) await notifier.notify(res.reply, 'info');
  });
  notifier.presence = presence;

  // Activity journal: which project a window belongs to, from the terminal's folder or the title.
  let projects: Project[] = [];
  let projectsAt = 0;
  const projectOf = (title: string, cwd: string | null): string | null => {
    if (Date.now() - projectsAt > 10 * 60_000) {
      projectsAt = Date.now();
      void findProjects({ exec }).then((p) => (projects = p)).catch(() => {});
    }
    if (cwd) {
      const hit = projects.filter((p) => cwd === p.path || cwd.startsWith(`${p.path}/`)).sort((a, b) => b.path.length - a.path.length)[0];
      if (hit) return hit.name;
    }
    const t = title.toLowerCase();
    const named = projects.filter((p) => p.name.length >= 3 && t.includes(p.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
    return named?.name ?? null;
  };
  const activitySampler = new ActivitySampler(exec, activity, () => presence.away, projectOf, (pid) => terminalCwd(pid));
  presence.onReturn(() => {
    notifier.welcomeBack();
  });
  presence.onBreakNudge((minutes) => {
    const hours = minutes >= 90 ? `${Math.round(minutes / 30) / 2} hours` : `${minutes} minutes`;
    void notifier.notify(`You've been at it for ${hours} straight. Maybe stretch, grab some water, rest your eyes for a few minutes?`, 'info', 'low');
  });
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
    notifier,
    agent,
    claudeCode,
    commands,
    battery,
    disk,
    servicesMonitor,
    docker,
    schedules,
    scheduleRunner,
    presence,
    activity,
    activitySampler,
    metrics,
    shutdown: () => {
      agent.shutdown?.();
      reminders.stop();
      battery.stop();
      disk.stop();
      servicesMonitor.stop();
      docker.stop();
      scheduleRunner.stop();
      presence.stop();
      activitySampler.stop();
      metrics.setWatching(false);
      try {
        db.close();
      } catch {
        /* already closed */
      }
    },
  };
}
