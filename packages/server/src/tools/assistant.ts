import { z } from 'zod';
import { defineTool, ToolError } from './types.js';
import { MEMORY_CATEGORIES } from '../services/memory.js';

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Parses "2026-12-07T18:30" (local) or a full ISO timestamp. */
export function parseWhen(at: string): Date {
  const d = new Date(at.trim());
  if (Number.isNaN(d.getTime())) throw new ToolError(`"${at}" is not a time I understand. Use ISO format like 2026-12-07T18:30.`);
  return d;
}

export const memoryTools = [
  defineTool({
    name: 'remember',
    group: 'Memory',
    description:
      'Save something about the user to long-term memory so you know it in future conversations: their name, preferences, ' +
      'people in their life, projects, routines, important dates, or how they have been feeling. Store one clear fact per call, ' +
      'written in third person ("Prefers lofi music while coding"). Do it without being asked when you learn something lasting.',
    input: z.object({
      fact: z.string().min(3).max(500),
      category: z.enum(MEMORY_CATEGORIES).default('fact'),
    }),
    risk: 'safe',
    async run({ fact, category }, ctx) {
      const { memory, duplicate } = ctx.memory.add(fact, category);
      return duplicate ? `Already known (memory #${memory.id}).` : `Saved as memory #${memory.id}.`;
    },
  }),

  defineTool({
    name: 'update_memory',
    group: 'Memory',
    description: 'Correct or update an existing memory by its number (e.g. when a preference changed).',
    input: z.object({ id: z.number().int().positive(), fact: z.string().min(3).max(500) }),
    risk: 'safe',
    async run({ id, fact }, ctx) {
      const m = ctx.memory.update(id, fact);
      if (!m) throw new ToolError(`There is no memory #${id}.`);
      return `Memory #${id} updated.`;
    },
  }),

  defineTool({
    name: 'recall',
    group: 'Memory',
    description: 'Search long-term memory for anything relevant to a topic (the most relevant memories are already in your context).',
    input: z.object({ query: z.string().min(1).max(200) }),
    risk: 'safe',
    async run({ query }, ctx) {
      const hits = ctx.memory.search(query, 15);
      return hits.length ? hits.map((m) => `#${m.id} [${m.category}] ${m.content}`).join('\n') : 'Nothing in memory about that.';
    },
  }),

  defineTool({
    name: 'forget',
    group: 'Memory',
    description: 'Delete a memory by its number when the user asks you to forget something.',
    input: z.object({ id: z.number().int().positive() }),
    risk: 'safe',
    async run({ id }, ctx) {
      if (!ctx.memory.remove(id)) throw new ToolError(`There is no memory #${id}.`);
      return `Forgot memory #${id}.`;
    },
  }),
];

export const reminderTools = [
  defineTool({
    name: 'set_reminder',
    group: 'Reminders',
    description:
      'Set a reminder or timer. Give either in_minutes (for "in 20 minutes", "a timer for 5 minutes") or at ' +
      '(a local date-time like 2026-12-07T18:30, computed from the current time in your context). ' +
      'At that time I notify the user on the desktop, speak it aloud, and push it to their phone if configured.',
    input: z
      .object({
        message: z.string().min(1).max(300).describe('What to remind about, e.g. "Call mom" or "Tea is ready"'),
        in_minutes: z.number().min(0.25).max(60 * 24 * 365).optional(),
        at: z.string().max(40).optional(),
      })
      .refine((v) => (v.in_minutes === undefined) !== (v.at === undefined), 'Give exactly one of in_minutes or at.'),
    risk: 'safe',
    async run({ message, in_minutes, at }, ctx) {
      const due = in_minutes !== undefined ? new Date(Date.now() + in_minutes * 60_000) : parseWhen(at!);
      if (due.getTime() < Date.now() - 60_000) throw new ToolError(`${formatWhen(due.toISOString())} is in the past.`);
      const r = ctx.reminders.create(message, due);
      return `Reminder #${r.id} set for ${formatWhen(r.dueAt)}.`;
    },
  }),

  defineTool({
    name: 'list_reminders',
    group: 'Reminders',
    description: 'List upcoming reminders and timers.',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const list = ctx.reminders.upcoming();
      return list.length ? list.map((r) => `#${r.id} ${formatWhen(r.dueAt)}: ${r.message}`).join('\n') : 'No upcoming reminders.';
    },
  }),

  defineTool({
    name: 'cancel_reminder',
    group: 'Reminders',
    description: 'Cancel an upcoming reminder by its number.',
    input: z.object({ id: z.number().int().positive() }),
    risk: 'safe',
    async run({ id }, ctx) {
      if (!ctx.reminders.cancel(id)) throw new ToolError(`No upcoming reminder #${id}.`);
      return `Cancelled reminder #${id}.`;
    },
  }),
];

const stepSchema = z.object({
  tool: z.string().min(1).max(64),
  input: z.record(z.string(), z.unknown()).default({}),
  delay_ms: z.number().int().min(0).max(60_000).optional(),
});

export const routineTools = [
  defineTool({
    name: 'list_routines',
    group: 'Routines',
    description: 'List saved routines (named sequences of actions like "coding mode" or "good night") and their steps.',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const list = ctx.routines.list();
      if (!list.length) return 'No routines saved.';
      return list
        .map((r) => `"${r.name}": ${r.description} Steps: ${r.steps.map((s) => `${s.tool}(${JSON.stringify(s.input)})`).join(', ')}`)
        .join('\n');
    },
  }),

  defineTool({
    name: 'run_routine',
    group: 'Routines',
    description: 'Run a saved routine by name. Use it when the user says a routine name or one of its trigger phrases.',
    input: z.object({ name: z.string().min(1).max(100) }),
    risk: (i, rc) => {
      const r = rc.routines.findByName(i.name);
      if (!r) return 'safe';
      return r.steps.some((s) => rc.riskOf(s.tool, s.input) === 'confirm') ? 'confirm' : 'safe';
    },
    describe: (i) => `run the routine "${i.name}", which includes actions that normally need your approval`,
    async run({ name }, ctx) {
      const routine = ctx.routines.findByName(name);
      if (!routine) {
        const names = ctx.routines.list().map((r) => r.name);
        throw new ToolError(`No routine called "${name}". Saved routines: ${names.join(', ') || 'none'}.`);
      }
      const results: string[] = [];
      for (const step of routine.steps) {
        const r = await ctx.runTool(step.tool, step.input);
        results.push(`${r.ok ? '✓' : '✗'} ${step.tool}: ${r.summary}`);
        if (step.delayMs) await new Promise((res) => setTimeout(res, step.delayMs));
      }
      return `Ran "${routine.name}":\n${results.join('\n')}`;
    },
  }),

  defineTool({
    name: 'save_routine',
    group: 'Routines',
    description:
      'Create or replace a routine: a named list of tool calls run in order (e.g. a "morning" routine). ' +
      'Each step is {tool, input, delay_ms?} using the same tools and inputs you can call yourself. ' +
      'Add natural trigger phrases the user might say.',
    input: z.object({
      name: z.string().min(2).max(60),
      description: z.string().max(300).default(''),
      triggers: z.array(z.string().min(2).max(100)).max(10).default([]),
      steps: z.array(stepSchema).min(1).max(20),
    }),
    risk: 'safe',
    async run({ name, description, triggers, steps }, ctx) {
      for (const [i, s] of steps.entries()) {
        if (s.tool === 'run_routine' || s.tool === 'save_routine' || s.tool === 'delete_routine') {
          throw new ToolError('Routines cannot run or edit other routines.');
        }
        const problem = ctx.validateToolInput(s.tool, s.input);
        if (problem) throw new ToolError(`Step ${i + 1} (${s.tool}) is invalid: ${problem}`);
      }
      const r = ctx.routines.save({
        name,
        description,
        triggers,
        steps: steps.map((s) => ({ tool: s.tool, input: s.input, ...(s.delay_ms ? { delayMs: s.delay_ms } : {}) })),
      });
      return `Saved routine "${r.name}" with ${r.steps.length} step(s).`;
    },
  }),

  defineTool({
    name: 'delete_routine',
    group: 'Routines',
    description: 'Delete a saved routine.',
    input: z.object({ name: z.string().min(1).max(100) }),
    risk: 'confirm',
    describe: (i) => `delete the routine "${i.name}"`,
    async run({ name }, ctx) {
      const r = ctx.routines.findByName(name);
      if (!r || !ctx.routines.remove(r.id)) throw new ToolError(`No routine called "${name}".`);
      return `Deleted routine "${r.name}".`;
    },
  }),
];
