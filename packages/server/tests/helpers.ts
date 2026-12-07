import type Anthropic from '@anthropic-ai/sdk';
import type { Exec, RunOptions, RunResult } from '../src/desktop/exec.js';
import { CommandError } from '../src/desktop/exec.js';
import type { CreateParams, CreateMessage } from '../src/agent/agent.js';
import type { DesktopApp } from '../src/desktop/apps.js';

export interface ExecCall {
  cmd: string;
  args: string[];
  kind: 'run' | 'launch';
  input?: string;
}

type Handler = (args: string[], call: ExecCall) => Partial<RunResult> | string | Error | undefined;

/** Records every command instead of running it. Handlers return canned output per binary. */
export class FakeExec implements Exec {
  calls: ExecCall[] = [];
  handlers = new Map<string, Handler>();
  available = new Set<string>(['notify-send', 'wpctl', 'playerctl', 'hyprctl', 'brightnessctl', 'xdg-open', 'gtk-launch', 'grim', 'wl-copy', 'wl-paste']);

  on(cmd: string, handler: Handler): this {
    this.handlers.set(cmd, handler);
    this.available.add(cmd);
    return this;
  }

  async run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
    const call: ExecCall = { cmd, args, kind: 'run', input: opts.input };
    this.calls.push(call);
    const h = this.handlers.get(cmd);
    const out = h ? h(args, call) : '';
    if (out instanceof Error) throw out;
    const res: RunResult = typeof out === 'string' ? { stdout: out, stderr: '', code: 0 } : { stdout: '', stderr: '', code: 0, ...(out ?? {}) };
    if (res.code !== 0 && !opts.allowFail) throw new CommandError(`${cmd} failed: ${res.stderr || res.stdout}`, res.code, res.stderr);
    return res;
  }

  async launch(cmd: string, args: string[]): Promise<void> {
    this.calls.push({ cmd, args, kind: 'launch' });
    const h = this.handlers.get(cmd);
    const out = h?.(args, { cmd, args, kind: 'launch' });
    if (out instanceof Error) throw out;
  }

  has(cmd: string): boolean {
    return this.available.has(cmd);
  }

  commands(): string[] {
    return this.calls.map((c) => `${c.cmd} ${c.args.join(' ')}`.trim());
  }
}

export function app(id: string, name: string, extra: Partial<DesktopApp> = {}): DesktopApp {
  return { id, name, genericName: '', keywords: [], categories: [], binary: id.replace(/\.desktop$/, ''), wmClass: '', noDisplay: false, ...extra };
}

export const FAKE_APPS: DesktopApp[] = [
  app('firefox.desktop', 'Firefox', { genericName: 'Web Browser', categories: ['WebBrowser', 'Network'], binary: 'firefox' }),
  app('code.desktop', 'Visual Studio Code', { genericName: 'Text Editor', categories: ['Development', 'IDE'], binary: 'code' }),
  app('kitty.desktop', 'kitty', { genericName: 'Terminal emulator', categories: ['System', 'TerminalEmulator'], binary: 'kitty' }),
  app('org.gnome.Nautilus.desktop', 'Files', { genericName: 'File Manager', categories: ['FileManager'], binary: 'nautilus' }),
  app('spotify.desktop', 'Spotify', { categories: ['Audio', 'Music'], binary: 'spotify' }),
];

// ---------------------------------------------------------------------------
// Fake Claude

type Block = Anthropic.Beta.BetaContentBlock;
export type Step = Block[] | { blocks: Block[]; stop?: string } | Error | ((params: CreateParams) => Block[] | { blocks: Block[]; stop?: string } | Error);

let idCounter = 0;
export const text = (t: string): Block => ({ type: 'text', text: t, citations: null }) as Block;
export const toolUse = (name: string, input: Record<string, unknown>, id = `toolu_${++idCounter}`): Block =>
  ({ type: 'tool_use', id, name, input }) as Block;

/**
 * Plays back scripted responses, records each request, and checks that the
 * conversation the agent sends is valid by the API's rules.
 */
export class FakeClaude {
  requests: CreateParams[] = [];
  private steps: Step[] = [];

  script(...steps: Step[]): this {
    this.steps.push(...steps);
    return this;
  }

  get remaining(): number {
    return this.steps.length;
  }

  create: CreateMessage = async (params) => {
    // Deep-copy: the agent mutates its history array afterwards.
    this.requests.push(structuredClone(params));
    validateConversation(params);
    let step = this.steps.shift();
    if (step === undefined) throw new Error('FakeClaude: no scripted response left');
    if (typeof step === 'function') step = step(params);
    if (step instanceof Error) throw step;
    const { blocks, stop } = Array.isArray(step) ? { blocks: step, stop: undefined } : step;
    const stopReason = stop ?? (blocks.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
    return {
      id: `msg_${++idCounter}`,
      type: 'message',
      role: 'assistant',
      model: params.model,
      content: blocks,
      stop_reason: stopReason,
      stop_sequence: null,
      container: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    } as unknown as Anthropic.Beta.BetaMessage;
  };

  /** Text of the last user message sent in request n. */
  lastUserContent(n = this.requests.length - 1): Anthropic.Beta.BetaContentBlockParam[] {
    const msgs = this.requests[n]!.messages;
    const last = msgs[msgs.length - 1]!;
    return typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : (last.content ?? []);
  }
}

/** The rules the real API enforces; a violation here would be a 400 in production. */
export function validateConversation(params: CreateParams): void {
  const msgs = params.messages;
  if (!msgs.length) throw new Error('invalid: no messages');
  if (msgs[0]!.role !== 'user') throw new Error('invalid: first message must be user');
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i]!;
    if (i > 0 && msgs[i - 1]!.role === m.role) throw new Error(`invalid: consecutive ${m.role} messages at ${i}`);
    const content = typeof m.content === 'string' ? [] : (m.content ?? []);
    if (content.length === 0 && typeof m.content !== 'string') throw new Error(`invalid: empty content at ${i}`);
    if (m.role === 'assistant') {
      const ids = content.filter((b) => b.type === 'tool_use').map((b) => (b as { id: string }).id);
      if (!ids.length) continue;
      const next = msgs[i + 1];
      if (!next) {
        throw new Error(`invalid: tool_use at ${i} has no following tool_result`);
      }
      const nextContent = typeof next.content === 'string' ? [] : (next.content ?? []);
      // tool_result blocks must come first and cover every tool_use id.
      const resultIds: string[] = [];
      for (const b of nextContent) {
        if (b.type !== 'tool_result') break;
        resultIds.push(b.tool_use_id);
      }
      for (const id of ids) if (!resultIds.includes(id)) throw new Error(`invalid: tool_use ${id} not answered first in message ${i + 1}`);
      if (nextContent.some((b, j) => b.type === 'tool_result' && j >= resultIds.length)) throw new Error('invalid: tool_result after text');
    }
  }
  // A trailing assistant message is only valid as a pause_turn continuation (no client tool calls).
  const last = msgs[msgs.length - 1]!;
  if (last.role === 'assistant' && typeof last.content !== 'string' && (last.content ?? []).some((b) => b.type === 'tool_use')) {
    throw new Error('invalid: conversation ends with unanswered tool_use');
  }
}
