import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import type { ActionRecord, PendingConfirmationInfo } from '@siri-command/shared';
import type { AppConfig } from '../config.js';
import type { ToolRegistry } from '../tools/registry.js';
import type { ToolImage } from '../tools/types.js';
import type { RoutineStore } from '../services/routines.js';
import type { Agent, AgentInput, AgentResult } from './agent.js';
import { notifyStart } from './live.js';
import type { Brain } from './brain.js';
import { buildSystemPrompt } from './prompt.js';
import { classifyConfirmation, spokenConfirmation, toSpeakable } from './text.js';
import { createLogger } from '../logger.js';

const log = createLogger('claude-code');

/** How long one Claude Code run may take while nobody is waiting on an approval. */
const RUN_TIMEOUT_MS = 5 * 60_000;
/** Risky calls arriving this close together are asked about in one question. */
const CONFIRM_BATCH_MS = 400;
const MAX_TOOL_TEXT = 20_000;

// ---------------------------------------------------------------------------- runner

export interface RunRequest {
  prompt: string;
  systemPrompt: string;
  /** Claude Code session to continue, if any. */
  resumeId?: string;
  mcpUrl: string;
  mcpHeaders: Record<string, string>;
  webSearch: boolean;
  model?: string;
  effort: string;
  /** Claude Code's own MCP tool timeout; must outlast a pending approval. */
  toolTimeoutMs: number;
}

export interface RunResult {
  ok: boolean;
  text: string;
  sessionId?: string;
  /** Why it failed, if it did. */
  failure?: 'auth' | 'limit' | 'credits' | 'resume' | 'missing' | 'crash' | 'timeout' | 'killed';
}

export interface RunHandle {
  done: Promise<RunResult>;
  kill(): void;
}

export type ClaudeCodeRunner = (req: RunRequest) => RunHandle;

/** Finds the `claude` binary: explicit path, PATH, then the usual install locations. */
export function findClaudeBinary(explicit = ''): string | null {
  if (explicit) return existsSync(explicit) ? explicit : null;
  const dirs = [...(process.env.PATH ?? '').split(delimiter), join(homedir(), '.local', 'bin'), join(homedir(), '.claude', 'local'), '/usr/local/bin', '/usr/bin'];
  for (const d of dirs) {
    if (!d) continue;
    const p = join(d, 'claude');
    if (existsSync(p)) return p;
  }
  return null;
}

/** Environment for Claude Code: never pass API credentials, so the subscription is what gets used. */
export function claudeCodeEnv(base: NodeJS.ProcessEnv, toolTimeoutMs: number, binary: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_PROFILE', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX']) delete env[k];
  env.MCP_TOOL_TIMEOUT = String(toolTimeoutMs);
  env.MCP_TIMEOUT = '20000';
  env.DISABLE_AUTOUPDATER = '1';
  env.PATH = [dirname(binary), env.PATH ?? ''].filter(Boolean).join(delimiter);
  return env;
}

export function claudeCodeArgs(req: RunRequest): string[] {
  const mcpConfig = JSON.stringify({ mcpServers: { jarvis: { type: 'http', url: req.mcpUrl, headers: req.mcpHeaders } } });
  const args = [
    '-p',
    '--output-format',
    'json',
    // No shell/file/code tools and no user/project settings, hooks or plugins.
    '--restricted',
    '--tools',
    req.webSearch ? 'WebSearch' : '',
    '--strict-mcp-config',
    '--mcp-config',
    mcpConfig,
    '--allowedTools',
    req.webSearch ? 'mcp__jarvis,WebSearch' : 'mcp__jarvis',
    // Anything not allowed above is refused instead of prompting (there is nobody to prompt).
    '--permission-mode',
    'dontAsk',
    '--system-prompt',
    req.systemPrompt,
    '--effort',
    req.effort,
  ];
  if (req.model) args.push('--model', req.model);
  if (req.resumeId) args.push('--resume', req.resumeId);
  return args;
}

/** Interprets Claude Code's `--output-format json` result. */
export function parseClaudeOutput(stdout: string, stderr: string, code: number | null): RunResult {
  const line = stdout
    .trim()
    .split('\n')
    .reverse()
    .find((l) => l.trim().startsWith('{'));
  let parsed: { result?: string; session_id?: string; is_error?: boolean; subtype?: string } | null = null;
  if (line) {
    try {
      parsed = JSON.parse(line);
    } catch {
      parsed = null;
    }
  }
  const text = (parsed?.result ?? '').trim();
  const detail = `${text}\n${stderr}`;
  const failure = (): RunResult['failure'] => {
    if (/requires usage credits|usage credits|extra usage|switch to another model/i.test(detail)) return 'credits';
    if (/no conversation found|session .*not found|could not find session/i.test(detail)) return 'resume';
    if (/log ?in|logged out|authenticat|oauth|invalid api key|unauthori[sz]ed|expired/i.test(detail)) return 'auth';
    if (/usage limit|rate limit|limit reached|out of (credit|usage)|quota|too many requests/i.test(detail)) return 'limit';
    return 'crash';
  };
  if (!parsed) return { ok: false, text: stderr.trim().slice(0, 500), failure: failure() };
  if (parsed.is_error || code !== 0) return { ok: false, text, sessionId: parsed.session_id, failure: failure() };
  return { ok: true, text, sessionId: parsed.session_id };
}

export function systemClaudeRunner(binary: string, cwd: string): ClaudeCodeRunner {
  return (req) => {
    let killed = false;
    const child = spawn(binary, claudeCodeArgs(req), {
      cwd,
      env: claudeCodeEnv(process.env, req.toolTimeoutMs, binary),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const done = new Promise<RunResult>((res) => {
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d: Buffer) => {
        if (stdout.length < 2_000_000) stdout += d.toString();
      });
      child.stderr.on('data', (d: Buffer) => {
        if (stderr.length < 100_000) stderr += d.toString();
      });
      child.on('error', (err: NodeJS.ErrnoException) => {
        res({ ok: false, text: err.message, failure: err.code === 'ENOENT' ? 'missing' : 'crash' });
      });
      child.on('close', (code) => {
        if (killed) return res({ ok: false, text: '', failure: 'killed' });
        res(parseClaudeOutput(stdout, stderr, code));
      });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(req.prompt);
    return {
      done,
      kill: () => {
        killed = true;
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 3000).unref();
      },
    };
  };
}

// ---------------------------------------------------------------------------- agent

export interface McpToolResult {
  text: string;
  images?: ToolImage[];
  isError: boolean;
}

interface RiskyCall {
  name: string;
  input: unknown;
  description: string;
  resolve: (r: McpToolResult) => void;
}

interface Turn {
  token: string;
  sessionId: string;
  handle: RunHandle;
  result: RunResult | null;
  /** Where actions go: the HTTP request currently waiting on this turn. */
  record: (a: ActionRecord) => void;
  /** Live "tool starting" listener of the request currently waiting. */
  onToolStart?: (tool: string) => void;
  /** Risky calls waiting to be batched into one question. */
  queued: RiskyCall[];
  batchTimer: NodeJS.Timeout | null;
  /** Wakes up whoever is waiting: the run finished or approval is needed. */
  wake: (() => void) | null;
}

interface Pending {
  calls: RiskyCall[];
  info: PendingConfirmationInfo;
  expiresAt: number;
  timer: NodeJS.Timeout;
}

interface Session {
  id: string;
  claudeSessionId: string | null;
  lastActive: number;
  turn: Turn | null;
  pending: Pending | null;
  lock: Promise<void>;
}

export interface ClaudeCodeDeps {
  config: AppConfig;
  registry: ToolRegistry;
  routines: RoutineStore;
  /** The API agent (without a model): used for tool execution, quick rules and context. */
  tools: Agent;
  runner: ClaudeCodeRunner | null;
  /** Base URL Claude Code uses to reach this server's MCP endpoint. */
  mcpBaseUrl: string;
  /** `claude auth status` (null if the binary is missing). */
  authStatus: () => Promise<{ loggedIn: boolean; authMethod?: string } | null>;
}

export class ClaudeCodeAgent implements Brain {
  readonly backend = 'claude-code' as const;
  llmProblem: string | null = null;
  private readonly sessions = new Map<string, Session>();
  private readonly turnsByToken = new Map<string, Turn>();
  private readonly system: string;

  constructor(private readonly deps: ClaudeCodeDeps) {
    this.system =
      buildSystemPrompt(deps.config) +
      '\n\n# Tools in this session\nYour computer tools are provided by the "jarvis" MCP server and appear with the prefix mcp__jarvis__ (for example mcp__jarvis__set_volume). ' +
      (deps.config.CLAUDE_WEB_SEARCH ? 'For web searches use the WebSearch tool. ' : '') +
      'You have no shell, file-editing or code tools here; use only these.';
  }

  get llmConfigured(): boolean {
    return this.deps.runner !== null;
  }

  async checkConnection(): Promise<string | null> {
    if (!this.deps.runner) {
      this.llmProblem = 'Claude Code was not found. Install it, or set CLAUDE_CODE_PATH in .env.';
      return this.llmProblem;
    }
    try {
      const status = await this.deps.authStatus();
      if (!status) this.llmProblem = 'Claude Code was not found. Install it, or set CLAUDE_CODE_PATH in .env.';
      else if (!status.loggedIn) this.llmProblem = 'Claude Code is not signed in: run "claude auth login" (or open claude and use /login), then restart JARVIS.';
      else this.llmProblem = null;
    } catch {
      /* status check is best effort */
    }
    return this.llmProblem;
  }

  reset(sessionId: string): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    this.clearPending(s, 'Not performed: the conversation was reset.');
    this.endTurn(s, true);
    this.sessions.delete(sessionId);
  }

  pendingFor(sessionId: string): PendingConfirmationInfo | null {
    return this.sessions.get(sessionId)?.pending?.info ?? null;
  }

  runToolDirect(sessionId: string, name: string, input: unknown, onAction?: (a: ActionRecord) => void): Promise<AgentResult> {
    return this.deps.tools.runToolDirect(sessionId, name, input, onAction);
  }

  shutdown(): void {
    for (const s of this.sessions.values()) {
      this.clearPending(s, 'Not performed: JARVIS is shutting down.');
      this.endTurn(s, true);
    }
  }

  async handle(input: AgentInput): Promise<AgentResult> {
    const session = this.session(input.sessionId);
    return this.exclusive(session, async () => {
      session.lastActive = Date.now();
      const actions: ActionRecord[] = [];
      const record = (a: ActionRecord) => {
        actions.push(a);
        try {
          input.onAction?.(a);
        } catch {
          /* listeners must not break the turn */
        }
      };
      try {
        if (session.pending && session.turn) {
          session.turn.record = record;
          session.turn.onToolStart = input.onToolStart;
          this.answerPending(session, input);
          return await this.waitForTurn(session, session.turn, record, actions, input);
        }
        if (session.turn) this.endTurn(session, true); // a stale run nobody is waiting for

        if (!this.deps.runner || this.deps.config.QUICK_COMMANDS === 'always') {
          const quick = await this.deps.tools.quickCommand(session.id, input.text, record, actions);
          if (quick) return quick;
          if (!this.deps.runner) return this.unavailable(actions);
        }
        const prompt = await this.deps.tools.promptFor(session.id, input);
        const turn = this.startTurn(session, prompt, record);
        turn.onToolStart = input.onToolStart;
        return await this.waitForTurn(session, turn, record, actions, input);
      } catch (err) {
        log.error({ err }, 'Claude Code turn failed');
        return { reply: 'Something went wrong on my side. Please try again.', status: 'error', actions, handledBy: 'none' };
      }
    });
  }

  /** Called by the MCP endpoint for each tool call Claude Code makes. */
  async callTool(token: string, name: string, input: unknown): Promise<McpToolResult> {
    const turn = this.turnsByToken.get(token);
    if (!turn) return { text: 'This request has ended.', isError: true };
    const rc = { routines: this.deps.routines };
    const valid = this.deps.registry.validate(name, input).ok;
    if (valid && this.deps.registry.riskOf(name, input, rc) === 'confirm') {
      return new Promise<McpToolResult>((resolveCall) => {
        turn.queued.push({ name, input, description: this.deps.registry.describe(name, input), resolve: resolveCall });
        if (!turn.batchTimer) {
          turn.batchTimer = setTimeout(() => {
            turn.batchTimer = null;
            turn.wake?.();
          }, CONFIRM_BATCH_MS);
        }
      });
    }
    return this.run(turn, name, input);
  }

  /** True if the token belongs to a running turn (used to authorize MCP requests). */
  isActiveToken(token: string): boolean {
    return this.turnsByToken.has(token);
  }

  // ------------------------------------------------------------------------------

  private async run(turn: Turn, name: string, input: unknown): Promise<McpToolResult> {
    notifyStart(turn.onToolStart, name);
    const res = await this.deps.tools.executeTool(turn.sessionId, name, input, (a) => turn.record(a));
    const text = res.text.length > MAX_TOOL_TEXT ? `${res.text.slice(0, MAX_TOOL_TEXT)}\n…(truncated)` : res.text || '(no output)';
    return { text, images: res.images, isError: !res.ok };
  }

  private startTurn(session: Session, prompt: string, record: (a: ActionRecord) => void): Turn {
    const token = randomBytes(24).toString('base64url');
    const c = this.deps.config;
    const handle = this.deps.runner!({
      prompt,
      systemPrompt: this.system,
      resumeId: session.claudeSessionId ?? undefined,
      mcpUrl: `${this.deps.mcpBaseUrl}/mcp/${token}`,
      mcpHeaders: { Authorization: `Bearer ${c.SIRI_API_KEY}` },
      webSearch: c.CLAUDE_WEB_SEARCH,
      model: c.CLAUDE_CODE_MODEL || undefined,
      effort: c.CLAUDE_EFFORT,
      toolTimeoutMs: (c.CONFIRM_TIMEOUT_SECONDS + 120) * 1000,
    });
    const turn: Turn = { token, sessionId: session.id, handle, result: null, record, queued: [], batchTimer: null, wake: null };
    this.turnsByToken.set(token, turn);
    session.turn = turn;
    void handle.done.then((r) => {
      turn.result = r;
      if (r.sessionId) session.claudeSessionId = r.sessionId;
      this.turnsByToken.delete(token);
      turn.wake?.();
      if (!turn.wake) log.info({ session: session.id, ok: r.ok }, 'Claude Code finished with nobody waiting');
    });
    return turn;
  }

  /** Waits until the run finishes or Claude wants to do something risky. */
  private async waitForTurn(session: Session, turn: Turn, record: (a: ActionRecord) => void, actions: ActionRecord[], input: AgentInput): Promise<AgentResult> {
    turn.record = record;
    for (;;) {
      if (turn.result) break;
      if (turn.queued.length && !turn.batchTimer) return this.askForApproval(session, turn, actions);
      const timedOut = await new Promise<boolean>((res) => {
        const timer = setTimeout(() => res(true), RUN_TIMEOUT_MS);
        turn.wake = () => {
          clearTimeout(timer);
          res(false);
        };
      });
      turn.wake = null;
      if (timedOut && !turn.result) {
        this.endTurn(session, true);
        return { reply: 'That took too long, so I stopped. Could you try again?', status: 'error', actions, handledBy: 'claude' };
      }
    }
    // Finished.
    turn.wake = null;
    if (session.turn === turn) session.turn = null;
    const r = turn.result!;
    turn.record = () => {};
    if (r.ok) {
      this.llmProblem = null;
      return { reply: toSpeakable(r.text || 'Done.'), status: 'success', actions, handledBy: 'claude' };
    }
    if (r.failure === 'resume' && session.claudeSessionId) {
      // The saved conversation is gone (e.g. cleaned up): start a fresh one once.
      session.claudeSessionId = null;
      const fresh = this.startTurn(session, await this.deps.tools.promptFor(session.id, input), record);
      return this.waitForTurn(session, fresh, record, actions, input);
    }
    return this.failed(session, r, input, record, actions);
  }

  private askForApproval(session: Session, turn: Turn, actions: ActionRecord[]): AgentResult {
    const calls = turn.queued.splice(0);
    const expiresAt = Date.now() + this.deps.config.CONFIRM_TIMEOUT_SECONDS * 1000;
    const info: PendingConfirmationInfo = { actions: calls.map((c) => c.description), expiresAt: new Date(expiresAt).toISOString() };
    const timer = setTimeout(() => {
      if (session.pending?.info === info) this.clearPending(session, 'Not performed: the user did not confirm in time.');
    }, expiresAt - Date.now());
    timer.unref();
    session.pending = { calls, info, expiresAt, timer };
    turn.record = () => {};
    return {
      reply: spokenConfirmation(info.actions),
      status: 'awaiting_confirmation',
      actions,
      confirmation: info,
      handledBy: 'claude',
    };
  }

  private answerPending(session: Session, input: AgentInput): void {
    const pending = session.pending!;
    const answer = input.confirm === true ? 'yes' : input.confirm === false ? 'no' : classifyConfirmation(input.text);
    if (answer === 'yes') {
      clearTimeout(pending.timer);
      session.pending = null;
      const turn = session.turn!;
      for (const call of pending.calls) void this.run(turn, call.name, call.input).then(call.resolve);
      return;
    }
    const said = input.text.trim();
    this.clearPending(
      session,
      answer === 'no'
        ? 'Not performed: the user declined.'
        : `Not performed: the user did not confirm. They said: "${said.slice(0, 300)}". Respond to that instead.`,
    );
  }

  private clearPending(session: Session, reason: string): void {
    const pending = session.pending;
    if (!pending) return;
    clearTimeout(pending.timer);
    session.pending = null;
    for (const call of pending.calls) {
      session.turn?.record({ tool: call.name, input: {}, ok: false, summary: reason, durationMs: 0 });
      call.resolve({ text: reason, isError: true });
    }
  }

  private async failed(session: Session, r: RunResult, input: AgentInput, record: (a: ActionRecord) => void, actions: ActionRecord[]): Promise<AgentResult> {
    log.warn({ failure: r.failure, detail: r.text.slice(0, 300) }, 'Claude Code run failed');
    const messages: Record<NonNullable<RunResult['failure']>, string> = {
      auth: "I can't use your Claude subscription right now: Claude Code isn't signed in. Run claude auth login, then try again.",
      credits: "The Claude model I'm set to use needs extra usage credits on your plan, so I didn't use it. Set CLAUDE_CODE_MODEL to sonnet in the env file and restart me.",
      limit: "I've hit the usage limit on your Claude plan for now, so I can only do simple commands until it resets.",
      missing: "I can't find Claude Code on this computer. Install it or set CLAUDE_CODE_PATH.",
      timeout: 'That took too long, so I stopped. Could you try again?',
      killed: 'I stopped that request.',
      resume: 'I lost track of our conversation. Could you say that again?',
      crash: 'Something went wrong talking to Claude. Please try again.',
    };
    const failure = r.failure ?? 'crash';
    if (failure === 'auth') this.llmProblem = 'Claude Code is not signed in: run "claude auth login", then restart JARVIS.';
    if (failure === 'limit') this.llmProblem = 'Your Claude plan usage limit is reached; simple commands still work.';
    if (failure === 'missing') this.llmProblem = messages.missing;
    if (failure === 'credits') this.llmProblem = `Model "${this.deps.config.CLAUDE_CODE_MODEL || 'Claude Code default'}" needs extra usage credits on your plan; set CLAUDE_CODE_MODEL=sonnet in .env and restart.`;
    if (actions.length === 0 && failure !== 'killed') {
      const quick = await this.deps.tools.quickCommand(session.id, input.text, record, actions);
      if (quick) return quick;
    }
    const done = actions.filter((a) => a.ok).map((a) => a.summary);
    const reply = done.length ? `${done.join(' ')} But then something went wrong.` : messages[failure];
    return { reply, status: 'error', actions, handledBy: actions.length ? 'claude' : 'none' };
  }

  private unavailable(actions: ActionRecord[]): AgentResult {
    return {
      reply: "I can only handle simple commands right now because I can't find Claude Code. Install it or set CLAUDE_CODE_PATH, then restart me.",
      status: 'error',
      actions,
      handledBy: 'none',
    };
  }

  private endTurn(session: Session, kill: boolean): void {
    const turn = session.turn;
    if (!turn) return;
    if (turn.batchTimer) clearTimeout(turn.batchTimer);
    for (const call of turn.queued.splice(0)) call.resolve({ text: 'Not performed: the request was cancelled.', isError: true });
    this.turnsByToken.delete(turn.token);
    turn.record = () => {};
    if (kill && !turn.result) turn.handle.kill();
    session.turn = null;
  }

  private session(id: string): Session {
    const idleMs = this.deps.config.SESSION_IDLE_MINUTES * 60_000;
    const existing = this.sessions.get(id);
    if (existing) {
      if (Date.now() - existing.lastActive > idleMs && !existing.pending && !existing.turn) existing.claudeSessionId = null;
      return existing;
    }
    const s: Session = { id, claudeSessionId: null, lastActive: Date.now(), turn: null, pending: null, lock: Promise.resolve() };
    this.sessions.set(id, s);
    return s;
  }

  private async exclusive<T>(session: Session, fn: () => Promise<T>): Promise<T> {
    const previous = session.lock;
    let release!: () => void;
    session.lock = new Promise<void>((r) => (release = r));
    await previous.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

/** `claude auth status --json`, or null if the binary can't be run. */
export function claudeAuthStatus(binary: string | null): () => Promise<{ loggedIn: boolean; authMethod?: string } | null> {
  return () =>
    new Promise((res) => {
      if (!binary) return res(null);
      const child = spawn(binary, ['auth', 'status', '--json'], { env: claudeCodeEnv(process.env, 60_000, binary), stdio: ['ignore', 'pipe', 'ignore'] });
      let out = '';
      const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
      child.stdout.on('data', (d: Buffer) => (out += d.toString()));
      child.on('error', () => {
        clearTimeout(timer);
        res(null);
      });
      child.on('close', () => {
        clearTimeout(timer);
        try {
          const j = JSON.parse(out) as { loggedIn?: boolean; authMethod?: string };
          res({ loggedIn: Boolean(j.loggedIn), authMethod: j.authMethod });
        } catch {
          res({ loggedIn: false });
        }
      });
    });
}

export function claudeCodeWorkdir(repoRoot: string): string {
  const dir = resolve(repoRoot, 'data', 'claude-code');
  mkdirSync(dir, { recursive: true });
  return dir;
}

