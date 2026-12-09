import Anthropic from '@anthropic-ai/sdk';
import type { ActionRecord, CommandSource, CommandStatus, PendingConfirmationInfo } from '@siri-command/shared';
import type { AppConfig } from '../config.js';
import type { ToolRegistry } from '../tools/registry.js';
import { redactInput } from '../tools/registry.js';
import type { ToolContext } from '../tools/types.js';
import type { MemoryStore } from '../services/memory.js';
import type { RoutineStore } from '../services/routines.js';
import { buildSystemPrompt, buildTurnContext } from './prompt.js';
import { classifyConfirmation, spokenConfirmation, toSpeakable } from './text.js';
import { matchQuick } from './quick.js';
import { createLogger } from '../logger.js';
import type { Brain } from './brain.js';
import { notifyStart } from './live.js';

const log = createLogger('agent');

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ContentParam = Anthropic.Beta.BetaContentBlockParam;
type ToolUse = Anthropic.Beta.BetaToolUseBlock;
type ToolResult = Anthropic.Beta.BetaToolResultBlockParam;
export type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type CreateMessage = (params: CreateParams) => Promise<Anthropic.Beta.BetaMessage>;

const MAX_MODEL_CALLS = 14;
const MAX_PAUSES = 5;
const MAX_TOOL_TEXT = 20_000;
const ROTATE_AFTER_MESSAGES = 160;

interface Pending {
  uses: ToolUse[];
  riskyIds: Set<string>;
  info: PendingConfirmationInfo;
  expiresAt: number;
  source: CommandSource;
}

interface Session {
  id: string;
  messages: MessageParam[];
  lastActive: number;
  pending: Pending | null;
  container: { id: string; expiresAt: number } | null;
  lock: Promise<void>;
  recap: string[];
  /** Live "tool starting" listener for the turn in progress. */
  onToolStart?: (tool: string) => void;
}

export interface AgentInput {
  text: string;
  sessionId: string;
  source: CommandSource;
  confirm?: boolean;
  /** Called as each tool finishes (for live progress in the dashboard). */
  onAction?: (action: ActionRecord) => void;
  /** Called just before each tool runs. */
  onToolStart?: (tool: string) => void;
}

export interface AgentResult {
  reply: string;
  status: CommandStatus;
  actions: ActionRecord[];
  confirmation?: PendingConfirmationInfo;
  handledBy: 'claude' | 'offline' | 'none';
}

export interface AgentDeps {
  config: AppConfig;
  registry: ToolRegistry;
  memory: MemoryStore;
  routines: RoutineStore;
  /** Builds the tool context for a session (the agent adds runTool/validate). */
  toolContext: (sessionId: string) => Omit<ToolContext, 'runTool' | 'validateToolInput'>;
  /** Null when no Claude credentials are configured: only quick commands work. */
  createMessage: CreateMessage | null;
  /** Cheap request (no tokens) that fails if credentials or the model id are wrong. */
  probe?: () => Promise<unknown>;
  /** Extra per-turn context (focused window, battery). Must never throw. */
  environment: () => Promise<{ activeWindow?: string | null; battery?: string | null }>;
}

class TurnFailed extends Error {
  constructor(
    readonly userMessage: string,
    readonly cause: unknown,
    readonly unreachable: boolean,
  ) {
    super(userMessage);
  }
}

export class Agent implements Brain {
  readonly backend = 'api' as const;
  private readonly sessions = new Map<string, Session>();
  private readonly system: string;

  constructor(private readonly deps: AgentDeps) {
    this.system = buildSystemPrompt(deps.config);
  }

  /** When true, offline rules still run with QUICK_COMMANDS=never (used when no brain is reachable). */
  private get allowQuickWhenNever(): boolean {
    return !this.deps.createMessage;
  }

  /** Last credential/billing problem seen talking to Claude (cleared on the next success). */
  llmProblem: string | null = null;

  get llmConfigured(): boolean {
    return this.deps.createMessage !== null;
  }

  /**
   * Checks credentials and the model id without spending tokens, so problems show up
   * in /api/health and the dashboard before the user asks anything.
   */
  async checkConnection(): Promise<string | null> {
    if (!this.deps.createMessage || !this.deps.probe) return this.llmProblem;
    try {
      await this.deps.probe();
      this.llmProblem = null;
    } catch (err) {
      if (err instanceof Anthropic.NotFoundError) {
        this.llmProblem = `The model "${this.deps.config.CLAUDE_MODEL}" isn't available to this account. Check CLAUDE_MODEL in .env.`;
      } else if (err instanceof Anthropic.APIConnectionError) {
        this.llmProblem = null; // offline right now; not a configuration problem
      } else {
        this.classify(err); // sets llmProblem for credential/billing errors
      }
    }
    return this.llmProblem;
  }

  /** Drops a conversation (dashboard "new chat"). */
  reset(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  pendingFor(sessionId: string): PendingConfirmationInfo | null {
    return this.sessions.get(sessionId)?.pending?.info ?? null;
  }

  async handle(input: AgentInput): Promise<AgentResult> {
    const session = this.session(input.sessionId);
    return this.exclusive(session, async () => {
      session.lastActive = Date.now();
      session.onToolStart = input.onToolStart;
      const actions: ActionRecord[] = [];
      const record = (a: ActionRecord) => {
        actions.push(a);
        try {
          input.onAction?.(a);
        } catch {
          /* a listener must never break the turn */
        }
      };
      try {
        if (session.pending) return await this.resolvePending(session, input, record, actions);
        return await this.newTurn(session, input, record, actions);
      } catch (err) {
        if (err instanceof TurnFailed) {
          if (err.unreachable && actions.length === 0) {
            const quick = await this.tryQuick(session, input.text, record, actions);
            if (quick) return quick;
          }
          const done = actions.filter((a) => a.ok).map((a) => a.summary);
          const reply = done.length ? `${done.join(' ')} But then ${lowerFirst(err.userMessage)}` : err.userMessage;
          return { reply, status: 'error', actions, handledBy: actions.length ? 'claude' : 'none' };
        }
        log.error({ err }, 'Unexpected agent failure');
        return { reply: 'Something went wrong on my side. Please try again.', status: 'error', actions, handledBy: 'none' };
      }
    });
  }

  /**
   * Runs one tool without asking for confirmation. Only for explicit user clicks in the
   * authenticated dashboard (e.g. "Run routine"), never for model-chosen actions.
   */
  async runToolDirect(sessionId: string, name: string, input: unknown, onAction?: (a: ActionRecord) => void): Promise<AgentResult> {
    const session = this.session(sessionId);
    return this.exclusive(session, async () => {
      const actions: ActionRecord[] = [];
      const res = await this.execute(session, name, input, (a) => {
        actions.push(a);
        onAction?.(a);
      });
      return { reply: toSpeakable(res.text), status: res.ok ? 'success' : 'error', actions, handledBy: 'offline' };
    });
  }

  // ---- Helpers shared with other brains (the Claude Code backend) ----------------

  /** Runs one tool with the full tool context, audit and live progress. */
  async executeTool(sessionId: string, name: string, input: unknown, record: (a: ActionRecord) => void) {
    return this.execute(this.session(sessionId), name, input, record);
  }

  /** Offline keyword rules; null if nothing matched (or quick commands are off). */
  async quickCommand(sessionId: string, text: string, record: (a: ActionRecord) => void, actions: ActionRecord[]): Promise<AgentResult | null> {
    return this.tryQuick(this.session(sessionId), text, record, actions);
  }

  /** The user's text with the per-turn context block in front. */
  async promptFor(sessionId: string, input: AgentInput): Promise<string> {
    const session = this.session(sessionId);
    session.recap = [];
    return this.userText(session, input);
  }

  // ---------------------------------------------------------------------------

  private async newTurn(session: Session, input: AgentInput, record: (a: ActionRecord) => void, actions: ActionRecord[]): Promise<AgentResult> {
    const mode = this.deps.config.QUICK_COMMANDS;
    if (!this.deps.createMessage || mode === 'always') {
      const quick = await this.tryQuick(session, input.text, record, actions);
      if (quick) return quick;
      if (!this.deps.createMessage) {
        return {
          reply: "I can only handle simple commands right now because my connection to Claude isn't set up. Add an Anthropic API key or run ant auth login, then restart me.",
          status: 'error',
          actions,
          handledBy: 'none',
        };
      }
    }
    if (session.messages.length > ROTATE_AFTER_MESSAGES) this.rotate(session);
    const content: ContentParam[] = [{ type: 'text', text: await this.userText(session, input) }];
    return this.loop(session, content, input.source, record, actions);
  }

  private async userText(session: Session, input: AgentInput): Promise<string> {
    let env: { activeWindow?: string | null; battery?: string | null } = {};
    try {
      env = await this.deps.environment();
    } catch {
      /* context is best effort */
    }
    const context = buildTurnContext({
      now: new Date(),
      source: input.source,
      activeWindow: env.activeWindow,
      battery: env.battery,
      memories: this.deps.memory.contextFor(input.text),
      recap: session.messages.length === 0 ? session.recap : undefined,
    });
    return `${context}\n\n${input.text.trim()}`;
  }

  private async resolvePending(session: Session, input: AgentInput, record: (a: ActionRecord) => void, actions: ActionRecord[]): Promise<AgentResult> {
    const pending = session.pending!;
    session.pending = null;
    const expired = Date.now() > pending.expiresAt;
    const answer = expired ? 'expired' : input.confirm === true ? 'yes' : input.confirm === false ? 'no' : classifyConfirmation(input.text);
    const skip = new Map<string, string>();
    if (answer !== 'yes') {
      const reason =
        answer === 'expired'
          ? 'Not performed: the user did not confirm in time.'
          : answer === 'no'
            ? 'Not performed: the user declined.'
            : 'Not performed: the user did not clearly confirm (see their reply below).';
      for (const id of pending.riskyIds) skip.set(id, reason);
    }
    const results = await this.runTools(session, pending.uses, skip, record);
    const content: ContentParam[] = [...results];
    if ((answer === 'other' || answer === 'expired') && input.text.trim()) {
      content.push({ type: 'text', text: await this.userText(session, input) });
    }
    if (answer === 'no' || answer === 'yes') {
      // Keep the user's own words too (e.g. "yes, and then lock it").
      if (input.text.trim() && input.confirm === undefined) content.push({ type: 'text', text: `(User replied: "${input.text.trim()}")` });
    }
    return this.loop(session, content, input.source, record, actions);
  }

  private async tryQuick(session: Session, text: string, record: (a: ActionRecord) => void, actions: ActionRecord[]): Promise<AgentResult | null> {
    if (this.deps.config.QUICK_COMMANDS === 'never' && !this.allowQuickWhenNever) return null;
    const match = matchQuick(text);
    if (!match) return null;
    if (match.kind === 'reply') return { reply: match.text, status: 'success', actions, handledBy: 'offline' };
    const replies: string[] = [];
    let ok = true;
    for (const call of match.calls) {
      const res = await this.execute(session, call.tool, call.input, record);
      replies.push(res.text.split('\n')[0] ?? '');
      ok &&= res.ok;
    }
    return { reply: toSpeakable(replies.join(' ')), status: ok ? 'success' : 'error', actions, handledBy: 'offline' };
  }

  /** The tool-use loop: call Claude, run the tools it asks for, repeat until it answers. */
  private async loop(
    session: Session,
    content: ContentParam[],
    source: CommandSource,
    record: (a: ActionRecord) => void,
    actions: ActionRecord[],
  ): Promise<AgentResult> {
    session.messages.push({ role: 'user', content });
    let lastText = '';
    let pauses = 0;
    for (let call = 0; call < MAX_MODEL_CALLS; call++) {
      let resp: Anthropic.Beta.BetaMessage;
      try {
        resp = await this.callModel(session);
      } catch (err) {
        this.closeFailedTurn(session);
        throw err;
      }
      session.messages.push({ role: 'assistant', content: resp.content });
      if (resp.container?.id) session.container = { id: resp.container.id, expiresAt: Date.parse(resp.container.expires_at) || Date.now() + 30 * 60_000 };
      const text = resp.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join(' ')
        .trim();
      if (text) lastText = text;
      const done = (status: CommandStatus, fallback: string): AgentResult => ({
        reply: toSpeakable(lastText || fallback),
        status,
        actions,
        handledBy: 'claude',
      });

      switch (resp.stop_reason) {
        case 'pause_turn':
          // A server tool (web search) is still working: send the conversation back as-is to continue.
          if (++pauses > MAX_PAUSES) return done('error', "That's taking longer than expected. Could you ask again?");
          continue;
        case 'tool_use': {
          const uses = resp.content.filter((b): b is ToolUse => b.type === 'tool_use');
          if (!uses.length) return done('success', 'Done.');
          const rc = { routines: this.deps.routines };
          // Calls that can't run (unknown tool, invalid input) just fail with an error result; no point asking the user.
          const risky = uses.filter((u) => this.deps.registry.validate(u.name, u.input).ok && this.deps.registry.riskOf(u.name, u.input, rc) === 'confirm');
          if (risky.length) {
            const descriptions = risky.map((u) => this.deps.registry.describe(u.name, u.input));
            const expiresAt = Date.now() + this.deps.config.CONFIRM_TIMEOUT_SECONDS * 1000;
            const info: PendingConfirmationInfo = { actions: descriptions, expiresAt: new Date(expiresAt).toISOString() };
            session.pending = { uses, riskyIds: new Set(risky.map((u) => u.id)), info, expiresAt, source };
            return {
              reply: spokenConfirmation(descriptions),
              status: 'awaiting_confirmation',
              actions,
              confirmation: info,
              handledBy: 'claude',
            };
          }
          const results = await this.runTools(session, uses, new Map(), record);
          session.messages.push({ role: 'user', content: results });
          continue;
        }
        case 'refusal':
          return done('error', "I'm not able to help with that one.");
        case 'max_tokens':
          return done('success', 'I had more to say than fits in one answer. Ask me to continue if you want the rest.');
        case 'model_context_window_exceeded':
          this.rotate(session);
          return done('error', "Our conversation got too long for me to keep track of, so I've started fresh. Could you say that again?");
        default:
          return done('success', 'Done.');
      }
    }
    return { reply: toSpeakable(lastText || 'I got lost in the steps there. Could you try that again?'), status: 'error', actions, handledBy: 'claude' };
  }

  private async callModel(session: Session): Promise<Anthropic.Beta.BetaMessage> {
    const create = this.deps.createMessage!;
    const build = (): CreateParams => {
      const c = this.deps.config;
      const container = session.container && session.container.expiresAt > Date.now() + 60_000 ? session.container.id : undefined;
      const tools: Anthropic.Beta.BetaToolUnion[] = [...this.deps.registry.anthropicTools()];
      if (c.CLAUDE_WEB_SEARCH) tools.push({ type: 'web_search_20260318', name: 'web_search', max_uses: 5 });
      return {
        model: c.CLAUDE_MODEL,
        max_tokens: 16000,
        system: [{ type: 'text', text: this.system }],
        tools,
        messages: session.messages,
        output_config: { effort: c.CLAUDE_EFFORT },
        cache_control: { type: 'ephemeral' },
        ...(c.CLAUDE_FALLBACKS ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        ...(container ? { container } : {}),
      };
    };

    try {
      const res = await create(build());
      this.llmProblem = null;
      return res;
    } catch (err) {
      if (err instanceof Anthropic.BadRequestError) {
        log.warn({ err: err.message }, 'Claude rejected the request; repairing the conversation and retrying once');
        session.container = null;
        this.repair(session);
        try {
          return await create(build());
        } catch (err2) {
          throw this.classify(err2);
        }
      }
      throw this.classify(err);
    }
  }

  private classify(err: unknown): TurnFailed {
    log.error({ err: err instanceof Error ? err.message : err }, 'Claude request failed');
    if (err instanceof Anthropic.CredentialsError || err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      this.llmProblem = 'Claude sign-in missing or invalid: run "ant auth login" or set ANTHROPIC_API_KEY, then restart.';
      return new TurnFailed("I can't sign in to Claude. Please check the Anthropic API key or run ant auth login.", err, true);
    }
    if (err instanceof Anthropic.PaymentRequiredError) {
      this.llmProblem = 'The Anthropic account is out of credit.';
      return new TurnFailed('My Claude account seems to be out of credit, so I can only do simple commands for now.', err, true);
    }
    if (err instanceof Anthropic.RateLimitError) {
      return new TurnFailed("I'm being rate limited by Claude right now. Give me a minute and try again.", err, true);
    }
    if (err instanceof Anthropic.APIConnectionError) {
      return new TurnFailed("I can't reach Claude at the moment. Is the internet connection working?", err, true);
    }
    if (err instanceof Anthropic.InternalServerError || (err instanceof Anthropic.APIError && (err.status ?? 0) >= 500)) {
      return new TurnFailed('Claude is having trouble right now. Please try again in a moment.', err, true);
    }
    if (err instanceof Anthropic.BadRequestError) {
      return new TurnFailed('Something about that request confused me, so I reset our conversation. Please say it again.', err, false);
    }
    return new TurnFailed('Something went wrong talking to Claude. Please try again.', err, true);
  }

  /**
   * Keeps the history valid after a failed request: drops the user's message if nothing
   * ran, or closes the turn if tool results are already in it (they can't be removed
   * without orphaning the tool calls they answer).
   */
  private closeFailedTurn(session: Session): void {
    const last = session.messages.at(-1);
    if (!last || last.role !== 'user') return;
    const hasResults = Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_result');
    if (hasResults) session.messages.push({ role: 'assistant', content: [{ type: 'text', text: '(I lost my connection here and stopped.)' }] });
    else session.messages.pop();
  }

  /**
   * Last-resort recovery after a 400: keep only the newest user text so the next
   * request is valid (drops tool results that reference removed tool calls).
   */
  private repair(session: Session): void {
    const lastUser = [...session.messages].reverse().find((m) => m.role === 'user');
    const texts = Array.isArray(lastUser?.content)
      ? lastUser.content.filter((b): b is Anthropic.Beta.BetaTextBlockParam => b.type === 'text')
      : typeof lastUser?.content === 'string'
        ? [{ type: 'text' as const, text: lastUser.content }]
        : [];
    session.recap = recapOf(session.messages);
    session.pending = null;
    session.messages = [{ role: 'user', content: texts.length ? texts : [{ type: 'text', text: '(The previous request could not be completed. Ask the user what they would like.)' }] }];
  }

  private async runTools(session: Session, uses: ToolUse[], skip: Map<string, string>, record: (a: ActionRecord) => void): Promise<ToolResult[]> {
    const results: ToolResult[] = [];
    // Sequential on purpose: desktop actions often depend on order (open, then focus…).
    for (const use of uses) {
      const reason = skip.get(use.id);
      if (reason) {
        record({ tool: use.name, input: redactInput(use.input), ok: false, summary: reason, durationMs: 0 });
        results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: reason });
        continue;
      }
      const res = await this.execute(session, use.name, use.input, record);
      const text = res.text.length > MAX_TOOL_TEXT ? `${res.text.slice(0, MAX_TOOL_TEXT)}\n…(truncated)` : res.text || '(no output)';
      const content: ToolResult['content'] = res.images?.length
        ? [
            { type: 'text', text },
            ...res.images.map((img) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: img.mediaType, data: img.base64 } })),
          ]
        : text;
      results.push({ type: 'tool_result', tool_use_id: use.id, content, ...(res.ok ? {} : { is_error: true }) });
    }
    return results;
  }

  private async execute(session: Session, name: string, input: unknown, record: (a: ActionRecord) => void) {
    const ctx = this.contextFor(session, record);
    notifyStart(session.onToolStart, name);
    const res = await this.deps.registry.execute(name, input, ctx);
    const action: ActionRecord = { tool: name, input: redactInput(input), ok: res.ok, summary: res.summary, durationMs: res.durationMs };
    record(action);
    log.info({ session: session.id, tool: name, ok: res.ok, ms: res.durationMs }, res.summary);
    return { ...action, text: res.output.text, images: res.output.images };
  }

  private contextFor(session: Session, record: (a: ActionRecord) => void): ToolContext {
    const base = this.deps.toolContext(session.id);
    const ctx: ToolContext = {
      ...base,
      runTool: async (name, input) => {
        const r = await this.execute(session, name, input, record);
        return { tool: r.tool, input: r.input, ok: r.ok, summary: r.summary, durationMs: r.durationMs, text: r.text };
      },
      validateToolInput: (name, input) => {
        const v = this.deps.registry.validate(name, input);
        return v.ok ? null : v.error;
      },
    };
    return ctx;
  }

  private session(id: string): Session {
    const existing = this.sessions.get(id);
    const idleMs = this.deps.config.SESSION_IDLE_MINUTES * 60_000;
    if (existing && Date.now() - existing.lastActive < idleMs) return existing;
    const s: Session = {
      id,
      messages: [],
      lastActive: Date.now(),
      pending: null,
      container: null,
      lock: existing?.lock ?? Promise.resolve(),
      // After a long break, a short recap still helps "like I said earlier…".
      recap: existing ? recapOf(existing.messages) : [],
    };
    this.sessions.set(id, s);
    // Forget sessions nobody has used for a day.
    for (const [key, other] of this.sessions) if (Date.now() - other.lastActive > 24 * 3600_000) this.sessions.delete(key);
    return s;
  }

  private rotate(session: Session): void {
    session.recap = recapOf(session.messages);
    session.messages = [];
    session.pending = null;
    session.container = null;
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

/** Last few spoken lines of a conversation, used to give a fresh session some continuity. */
export function recapOf(messages: MessageParam[]): string[] {
  const lines: string[] = [];
  for (const m of messages) {
    const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content ?? []);
    for (const b of blocks) {
      if (b.type !== 'text' || !('text' in b)) continue;
      const t = (b.text as string).replace(/<context>[\s\S]*?<\/context>/g, '').replace(/^\(User replied:.*\)$/, '').trim();
      if (t) lines.push(`${m.role === 'user' ? 'User' : 'You'}: ${t.length > 200 ? `${t.slice(0, 197)}…` : t}`);
    }
  }
  return lines.slice(-6);
}


function lowerFirst(s: string): string {
  if (/^I\b/.test(s) || /^[A-Z]{2}/.test(s)) return s; // "I can't…", acronyms
  return s.charAt(0).toLowerCase() + s.slice(1);
}
