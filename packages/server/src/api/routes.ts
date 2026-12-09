import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { CommandResponse, CommandSource, HealthResponse } from '@siri-command/shared';
import type { Services } from '../container.js';
import { collectMetrics } from '../services/metrics.js';
import { MEMORY_CATEGORIES } from '../services/memory.js';
import { SOURCES } from '../services/commands.js';

export const VERSION = '2.0.0';
const startedAt = Date.now();

type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;
/** Express 4 doesn't catch async errors; this forwards them to the error handler. */
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(fn(req, res)).catch(next);
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
  return r.data;
}

const commandSchema = z.object({
  command: z.string().max(4000).optional(),
  text: z.string().max(4000).optional(),
  sessionId: z.string().max(64).regex(/^[\w.:-]*$/).optional(),
  source: z.enum(SOURCES as [string, ...string[]]).optional(),
  confirm: z.boolean().optional(),
});

const idParam = z.coerce.number().int().positive();

export function publicRoutes(services: Services): Router {
  const r = Router();
  r.get('/health', (_req, res) => {
    const body: HealthResponse = {
      status: 'ok',
      version: VERSION,
      assistant: services.config.ASSISTANT_NAME,
      llm: {
        provider: services.agent.backend === 'claude-code' ? 'claude-code' : 'anthropic',
        model: services.agent.backend === 'claude-code' ? services.config.CLAUDE_CODE_MODEL || 'claude-code-default' : services.config.CLAUDE_MODEL,
        configured: services.agent.llmConfigured,
        problem: services.agent.llmConfigured ? services.agent.llmProblem : 'No Claude credentials: run "ant auth login" or set ANTHROPIC_API_KEY.',
      },
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    };
    res.json(body);
  });
  return r;
}

export function apiRoutes(services: Services): Router {
  const r = Router();
  const { agent, commands, history, registry, routines, memory, reminders, jobs, config } = services;

  // ---- Commands -------------------------------------------------------------
  r.post(
    '/command',
    wrap(async (req, res) => {
      // Apple Shortcuts may send plain text instead of JSON.
      const body = typeof req.body === 'string' ? { command: req.body } : (req.body ?? {});
      const input = parse(commandSchema, body);
      const text = (input.command ?? input.text ?? '').trim();
      const source: CommandSource = (input.source as CommandSource | undefined) ?? (/Shortcuts|Siri|CFNetwork/i.test(req.get('user-agent') ?? '') ? 'siri' : 'api');
      if (!text && input.confirm === undefined) {
        const now = new Date().toISOString();
        const reply = "Sorry, I didn't catch that.";
        const empty: CommandResponse = {
          id: 'cmd_empty',
          sessionId: input.sessionId ?? source,
          status: 'error',
          reply,
          voiceResponse: reply,
          awaitingConfirmation: false,
          actions: [],
          handledBy: 'none',
          executionTimeMs: 0,
          timestamp: now,
        };
        res.json(empty);
        return;
      }
      res.json(await commands.process({ command: text, sessionId: input.sessionId, source, confirm: input.confirm }));
    }),
  );

  r.post('/sessions/:id/reset', (req, res) => {
    agent.reset(String(req.params.id));
    res.json({ ok: true });
  });

  r.get('/sessions/:id/pending', (req, res) => {
    res.json({ pending: agent.pendingFor(String(req.params.id)) });
  });

  // ---- History & audit -------------------------------------------------------
  r.get('/history', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    res.json(history.list(limit, offset));
  });

  r.get('/history/:id', (req, res) => {
    const entry = history.get(String(req.params.id));
    if (!entry) throw new HttpError(404, 'Not found');
    res.json(entry);
  });

  r.post(
    '/history/:id/replay',
    wrap(async (req, res) => {
      const entry = history.get(String(req.params.id));
      if (!entry) throw new HttpError(404, 'Not found');
      res.json(await commands.process({ command: entry.command, source: 'dashboard', sessionId: 'dashboard' }));
    }),
  );

  r.get('/audit', (req, res) => {
    res.json(history.auditLog(Math.min(Number(req.query.limit) || 200, 1000)));
  });

  // ---- Tools, routines, jobs ---------------------------------------------------
  r.get('/tools', (_req, res) => res.json(registry.info()));
  r.get('/jobs', (_req, res) => res.json(jobs.list()));

  r.get('/routines', (_req, res) => res.json(routines.list()));

  const routineSchema = z.object({
    name: z.string().min(2).max(60),
    description: z.string().max(300).default(''),
    triggers: z.array(z.string().min(1).max(100)).max(10).default([]),
    steps: z
      .array(z.object({ tool: z.string(), input: z.record(z.string(), z.unknown()).default({}), delayMs: z.number().int().min(0).max(60_000).optional() }))
      .min(1)
      .max(20),
  });

  r.post('/routines', (req, res) => {
    const body = parse(routineSchema, req.body);
    for (const [i, step] of body.steps.entries()) {
      if (['run_routine', 'save_routine', 'delete_routine'].includes(step.tool)) throw new HttpError(400, 'Routines cannot run or edit routines.');
      const v = registry.validate(step.tool, step.input);
      if (!v.ok) throw new HttpError(400, `Step ${i + 1} (${step.tool}): ${v.error}`);
    }
    res.json(routines.save(body));
  });

  r.post(
    '/routines/:id/run',
    wrap(async (req, res) => {
      const routine = routines.get(String(req.params.id));
      if (!routine) throw new HttpError(404, 'Not found');
      // A click in the authenticated dashboard is explicit approval, so this runs directly.
      res.json(await commands.runRoutineDirect(routine.name));
    }),
  );

  r.delete('/routines/:id', (req, res) => {
    if (!routines.remove(String(req.params.id))) throw new HttpError(404, 'Not found');
    res.json({ ok: true });
  });

  // ---- Memory -------------------------------------------------------------------
  r.get('/memories', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    res.json(q ? memory.search(q, 50) : memory.list());
  });

  const memorySchema = z.object({ content: z.string().min(2).max(500), category: z.enum(MEMORY_CATEGORIES).default('fact') });
  r.post('/memories', (req, res) => {
    const body = parse(memorySchema, req.body);
    res.json(memory.add(body.content, body.category).memory);
  });

  r.put('/memories/:id', (req, res) => {
    const id = parse(idParam, req.params.id);
    const body = parse(memorySchema.pick({ content: true }), req.body);
    const m = memory.update(id, body.content);
    if (!m) throw new HttpError(404, 'Not found');
    res.json(m);
  });

  r.delete('/memories/:id', (req, res) => {
    if (!memory.remove(parse(idParam, req.params.id))) throw new HttpError(404, 'Not found');
    res.json({ ok: true });
  });

  // ---- Reminders ----------------------------------------------------------------
  r.get('/reminders', (_req, res) => res.json({ upcoming: reminders.upcoming(), recent: reminders.recent(30) }));
  r.post('/reminders/:id/cancel', (req, res) => {
    if (!reminders.cancel(parse(idParam, req.params.id))) throw new HttpError(404, 'No upcoming reminder with that id');
    res.json({ ok: true });
  });

  // ---- System & settings ----------------------------------------------------------
  r.get(
    '/system/metrics',
    wrap(async (_req, res) => res.json(await collectMetrics())),
  );

  r.get('/settings', (_req, res) => {
    res.json({
      assistantName: config.ASSISTANT_NAME,
      userName: config.USER_NAME,
      backend: agent.backend,
      model: agent.backend === 'claude-code' ? config.CLAUDE_CODE_MODEL || 'Claude Code default' : config.CLAUDE_MODEL,
      effort: config.CLAUDE_EFFORT,
      webSearch: config.CLAUDE_WEB_SEARCH,
      fallbacks: config.CLAUDE_FALLBACKS,
      quickCommands: config.QUICK_COMMANDS,
      llmConfigured: agent.llmConfigured,
      sessionIdleMinutes: config.SESSION_IDLE_MINUTES,
      confirmTimeoutSeconds: config.CONFIRM_TIMEOUT_SECONDS,
      homeAssistant: Boolean(config.HASS_URL),
      phonePush: Boolean(config.NTFY_URL),
      port: config.SERVER_PORT,
      version: VERSION,
    });
  });

  return r;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { type?: string; status?: number; message?: string };
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Request body is not valid JSON.' });
    return;
  }
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request body too large.' });
    return;
  }
  res.status(500).json({ error: 'Internal server error' });
}

export { HttpError };
