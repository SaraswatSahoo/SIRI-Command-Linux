import { z } from 'zod';
import { readFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineTool, ToolError } from './types.js';
import { parseSpec } from '../services/schedules.js';
import { Hyprland } from '../desktop/hyprland.js';

const group = 'Briefings & away mode';

export const proactiveTools = [
  defineTool({
    name: 'save_schedule',
    group,
    description:
      'Create or change something JARVIS does on a schedule, like the morning briefing or evening recap. ' +
      'when: "daily 09:00", "weekdays 8:30", "weekends 10am", "mon,wed,fri 18:00". prompt: what to do then, written as a request to yourself. ' +
      'The result is spoken at the laptop, or sent to the phone if the user is away. For one-off reminders use set_reminder instead.',
    input: z.object({ name: z.string().min(1).max(60), when: z.string().min(3).max(60), prompt: z.string().min(5).max(2000), enabled: z.boolean().default(true) }),
    risk: 'safe',
    async run({ name, when, prompt, enabled }, ctx) {
      if (!ctx.schedules) throw new ToolError('Schedules are not available.');
      try {
        parseSpec(when);
      } catch (err) {
        throw new ToolError((err as Error).message);
      }
      const s = ctx.schedules.save({ name, spec: when, prompt, enabled });
      return `Saved "${s.name}" for ${s.spec}${s.enabled ? '' : ' (off)'}.`;
    },
  }),

  defineTool({
    name: 'list_schedules',
    group,
    description: 'List scheduled briefings and tasks (morning briefing, evening recap, …) with their times and whether they are on.',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const all = ctx.schedules?.list() ?? [];
      if (!all.length) return 'No schedules.';
      return all.map((s) => `- ${s.name}: ${s.spec}${s.enabled ? '' : ' (off)'} — ${s.prompt.slice(0, 120)}`).join('\n');
    },
  }),

  defineTool({
    name: 'toggle_schedule',
    group,
    description: 'Turn a schedule on or off ("stop the evening recap"), or delete it.',
    input: z.object({ name: z.string().min(1).max(60), action: z.enum(['on', 'off', 'delete']) }),
    risk: 'safe',
    async run({ name, action }, ctx) {
      if (!ctx.schedules) throw new ToolError('Schedules are not available.');
      const ok = action === 'delete' ? ctx.schedules.remove(name) : ctx.schedules.setEnabled(name, action === 'on');
      if (!ok) throw new ToolError(`No schedule called "${name}". Schedules: ${ctx.schedules.list().map((s) => s.name).join(', ') || 'none'}.`);
      return action === 'delete' ? `Deleted "${name}".` : `Turned ${action} "${name}".`;
    },
  }),

  defineTool({
    name: 'recent_activity',
    group,
    description: 'What the user asked JARVIS to do recently (for recaps and "what did I do today?").',
    input: z.object({ hours: z.number().min(1).max(168).default(16) }),
    risk: 'safe',
    async run({ hours }, ctx) {
      if (!ctx.history) throw new ToolError('History is not available.');
      const since = Date.now() - hours * 3600_000;
      const items = ctx.history
        .list(200)
        .filter((h) => new Date(h.createdAt).getTime() >= since && h.source !== 'schedule')
        .reverse();
      if (!items.length) return `Nothing in the last ${hours} hours.`;
      return items
        .map((h) => {
          const t = new Date(h.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const tools = h.actions.map((a) => a.tool).join(', ');
          return `${t} "${h.command.slice(0, 120)}"${tools ? ` → ${tools}` : ''}${h.status === 'error' ? ' (failed)' : ''}`;
        })
        .join('\n');
    },
  }),

  defineTool({
    name: 'whats_running',
    group,
    description:
      "Summary of what's going on: commands and jobs JARVIS started (still running or recently finished), JARVIS terminal windows, Docker containers. " +
      'Good for "is my build done?" from Siri while away.',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const lines: string[] = [];
      const jobs = ctx.jobs.list().slice(0, 10);
      lines.push(
        jobs.length ? 'Jobs:' : 'Jobs: none',
        ...jobs.map((j) => `- ${j.title}: ${j.status}${j.finishedAt ? ` (finished ${new Date(j.finishedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : ''}`),
      );
      try {
        const windows = (await new Hyprland(ctx.exec).clients()).filter((c) => /^(JARVIS|Claude Code):/.test(c.title));
        if (windows.length) lines.push('JARVIS windows:', ...windows.map((w) => `- ${w.title} (workspace ${w.workspace.name})`));
      } catch {
        /* not on Hyprland */
      }
      if (ctx.exec.has('docker')) {
        const d = await ctx.exec.run('docker', ['ps', '--format', '{{.Names}}: {{.Status}}'], { timeoutMs: 10_000, allowFail: true });
        if (d.code === 0) lines.push(d.stdout.trim() ? 'Containers:' : 'Containers: none running', ...d.stdout.trim().split('\n').filter(Boolean).map((l) => `- ${l}`));
      }
      return lines.join('\n');
    },
  }),

  defineTool({
    name: 'screen_to_phone',
    group,
    description: "Send a screenshot of the laptop's screen to the user's phone (for when they're away and ask what's on screen or how something looks).",
    input: z.object({}),
    risk: 'safe',
    available: ({ exec }) => exec.has('grim'),
    async run(_i, ctx) {
      if (!ctx.notifier?.phoneConfigured) throw new ToolError('Phone notifications are not set up (NTFY_URL in .env).');
      const file = join(tmpdir(), `jarvis-phone-${randomUUID()}.jpg`);
      try {
        await ctx.exec.run('grim', ['-t', 'jpeg', '-q', '70', file], { timeoutMs: 10_000 });
        const ok = await ctx.notifier.pushFile('Your screen', readFileSync(file), 'screen.jpg');
        if (!ok) throw new ToolError("Couldn't send the screenshot to the phone.");
        return 'Sent a screenshot to the phone.';
      } finally {
        rmSync(file, { force: true });
      }
    },
  }),
];
