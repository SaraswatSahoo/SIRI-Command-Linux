import { z } from 'zod';
import type Anthropic from '@anthropic-ai/sdk';
import type { ToolInfo } from '@siri-command/shared';
import { ToolError, type Risk, type RiskContext, type ToolContext, type ToolDef, type ToolOutput } from './types.js';
import { CommandError } from '../desktop/exec.js';
import { createLogger } from '../logger.js';
import { windowTools } from './windows.js';
import { inputTools } from './input.js';
import { careTools } from './care.js';
import { codingTools } from './coding.js';
import { browserTools } from './browser.js';
import { mouseTools } from './mouse.js';
import { proactiveTools } from './proactive.js';
import { voiceTools } from './voice.js';
import { phoneTools } from './phone.js';
import { CONSEQUENTIAL } from '../desktop/browser.js';
import { audioTools } from './audio.js';
import { desktopTools } from './desktop.js';
import { systemTools } from './system.js';
import { webTools } from './web.js';
import { fileTools } from './files.js';
import { shellTools, packageTools, devTools } from './shell.js';
import { networkTools } from './network.js';
import { memoryTools, reminderTools, routineTools } from './assistant.js';
import { homeAssistantTools } from './homeassistant.js';
import { clipboardTools } from './clipboard.js';
import { tidyTools } from './tidy.js';
import { studyTools } from './study.js';
import { activityTools } from './activity.js';
import { workspaceTools } from './workspaces.js';
import { researchTools } from './research.js';
import { notesTools } from './notes.js';

const log = createLogger('tools');

export const ALL_TOOLS: ToolDef[] = [
  ...windowTools,
  ...inputTools,
  ...careTools,
  ...tidyTools,
  ...clipboardTools,
  ...studyTools,
  ...activityTools,
  ...workspaceTools,
  ...researchTools,
  ...notesTools,
  ...codingTools,
  ...browserTools,
  ...mouseTools,
  ...proactiveTools,
  ...voiceTools,
  ...phoneTools,
  ...audioTools,
  ...desktopTools,
  ...systemTools,
  ...webTools,
  ...fileTools,
  ...networkTools,
  ...memoryTools,
  ...reminderTools,
  ...routineTools,
  ...packageTools,
  ...devTools,
  ...shellTools,
  ...homeAssistantTools,
] as unknown as ToolDef[];

export interface ToolRunResult {
  ok: boolean;
  output: ToolOutput;
  /** One line for logs, history and the dashboard. */
  summary: string;
  durationMs: number;
}

export function toJsonSchema(schema: z.ZodType): Anthropic.Beta.BetaTool.InputSchema {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  delete json.$schema;
  if (json.type !== 'object') throw new Error('Tool input schemas must be objects.');
  return json as Anthropic.Beta.BetaTool.InputSchema;
}

function formatZodError(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
}

/** Removes secrets before inputs are logged or shown in history. */
export function redactInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    out[k] = /password|token|secret|api_?key/i.test(k) ? '[redacted]' : typeof v === 'string' && v.length > 300 ? `${v.slice(0, 300)}…` : v;
  }
  return out;
}

/** Shell commands that delete, kill, overwrite or change the system. */
const DANGEROUS_COMMAND =
  /(^|[\s;&|(`])(sudo|doas|pkexec|rm|rmdir|shred|dd|mkfs(\.\w+)?|wipefs|fdisk|parted|sfdisk|kill|killall|pkill|shutdown|reboot|poweroff|halt|systemctl|loginctl|pacman|yay|paru|chmod|chown|chattr|mv|truncate|crontab|userdel|passwd|git\s+(push|reset|clean|checkout\s+--|branch\s+-D)|docker\s+(rm|rmi|prune|system\s+prune|volume\s+rm)|curl[^|]*\|\s*(ba|z)?sh|wget[^|]*\|\s*(ba|z)?sh)\b|>(?!&)|\bfind\b[^;|]*-(delete|exec)/;

/** With CONFIRM_LEVEL=minimal, the only actions still confirmed: hard or impossible to undo. */
export function hardToUndo(name: string, input: Record<string, unknown>): boolean {
  switch (name) {
    case 'power_action':
      return ['shutdown', 'reboot', 'logout', 'hibernate'].includes(String(input.action));
    case 'remove_package':
    case 'trash_files':
    case 'close_workspace':
      return true;
    case 'write_text_file':
      return input.mode === 'overwrite';
    case 'run_command':
      return DANGEROUS_COMMAND.test(String(input.command ?? ''));
    case 'browser_click':
      return input.consequential === true || CONSEQUENTIAL.test(String(input.label ?? ''));
    case 'click':
      return input.consequential === true || CONSEQUENTIAL.test(String(input.label ?? ''));
    case 'drag':
      return input.consequential === true;
    case 'browser_type':
      return input.consequential === true;
    case 'clean_up':
      return (input.targets as string[] | undefined)?.some((t) => t === 'docker' || t === 'old_node_modules') ?? false;
    case 'type_text':
      // Typing a command and pressing Enter is running it.
      return input.press_enter === true && DANGEROUS_COMMAND.test(String(input.text ?? ''));
    case 'ha_call_service':
      return true; // only reaches here for locks, alarms, garage/doors (see the tool's risk)
    case 'run_routine':
      return true; // its steps include something hard to undo (risk is computed per step)
    default:
      return false;
  }
}

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDef>();
  private schemaCache: Anthropic.Beta.BetaTool[] | null = null;

  private readonly confirmLevel: 'minimal' | 'standard' | 'off';

  constructor(defs: ToolDef[], availability: Pick<ToolContext, 'config' | 'exec'>) {
    this.confirmLevel = availability.config.CONFIRM_LEVEL ?? 'minimal';
    for (const def of defs) {
      if (this.tools.has(def.name)) throw new Error(`Duplicate tool name: ${def.name}`);
      if (def.available && !def.available(availability)) continue;
      this.tools.set(def.name, def);
    }
  }

  get(name: string): ToolDef | undefined {
    return this.tools.get(name);
  }

  names(): string[] {
    return [...this.tools.keys()];
  }

  info(): ToolInfo[] {
    return [...this.tools.values()].map((t) => ({
      name: t.name,
      group: t.group,
      description: t.description,
      risk: typeof t.risk === 'function' ? 'depends' : t.risk,
      enabled: true,
    }));
  }

  /**
   * Tool definitions for the Claude API. Built once and returned identically on every
   * request: changing the tool list mid-conversation would break prompt caching.
   */
  anthropicTools(): Anthropic.Beta.BetaTool[] {
    if (!this.schemaCache) {
      this.schemaCache = [...this.tools.values()].map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: toJsonSchema(t.input),
      }));
    }
    return this.schemaCache;
  }

  validate(name: string, input: unknown): { ok: true; data: unknown } | { ok: false; error: string } {
    const def = this.tools.get(name);
    if (!def) return { ok: false, error: `Unknown tool "${name}".` };
    const parsed = def.input.safeParse(input ?? {});
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, error: formatZodError(parsed.error) };
  }

  /** Unknown tools and invalid inputs are treated as 'confirm' so nothing slips through on a parse error. */
  riskOf(name: string, input: unknown, rc: Omit<RiskContext, 'riskOf'>): Risk {
    const def = this.tools.get(name);
    const v = this.validate(name, input);
    if (!def || !v.ok) return 'confirm';
    let base: Risk;
    try {
      base = typeof def.risk === 'string' ? def.risk : def.risk(v.data, { ...rc, riskOf: (n, i) => this.riskOf(n, i, rc) });
    } catch {
      base = 'confirm';
    }
    if (base !== 'confirm' || this.confirmLevel === 'standard') return base;
    if (this.confirmLevel === 'off') return 'safe';
    return hardToUndo(name, v.data as Record<string, unknown>) ? 'confirm' : 'safe';
  }

  /** Human sentence for a confirmation prompt. */
  describe(name: string, input: unknown): string {
    const def = this.tools.get(name);
    const v = this.validate(name, input);
    if (def?.describe && v.ok) {
      try {
        return def.describe(v.data);
      } catch {
        /* fall through */
      }
    }
    return `${name.replace(/_/g, ' ')} ${JSON.stringify(redactInput(input))}`;
  }

  async execute(name: string, input: unknown, ctx: ToolContext): Promise<ToolRunResult> {
    const started = Date.now();
    const done = (ok: boolean, output: ToolOutput): ToolRunResult => ({
      ok,
      output,
      summary: (output.text.split('\n')[0] ?? '').slice(0, 200),
      durationMs: Date.now() - started,
    });

    const def = this.tools.get(name);
    if (!def) return done(false, { text: `Unknown tool "${name}". Available tools: ${this.names().join(', ')}.` });
    const parsed = def.input.safeParse(input ?? {});
    if (!parsed.success) return done(false, { text: `Invalid input for ${name}: ${formatZodError(parsed.error)}` });

    try {
      const out = await def.run(parsed.data, ctx);
      return done(true, typeof out === 'string' ? { text: out } : out);
    } catch (err) {
      if (err instanceof ToolError || err instanceof CommandError) return done(false, { text: err.message });
      log.error({ err, tool: name }, 'Tool crashed');
      return done(false, { text: `${name} failed unexpectedly: ${(err as Error).message ?? String(err)}` });
    }
  }
}
