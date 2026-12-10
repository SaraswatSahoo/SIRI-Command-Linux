import { z } from 'zod';
import { defineTool, ToolError } from './types.js';
import { formatDuration, spanMs, type ActivitySpan } from '../services/activity.js';

const group = 'Activity';
const SAMPLE_MS = 30_000;

export function rangeOf(range: 'today' | 'yesterday' | 'week', now = new Date()): { from: Date; to: Date; label: string } {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  if (range === 'yesterday') return { from: new Date(midnight.getTime() - 86_400_000), to: midnight, label: 'yesterday' };
  if (range === 'week') return { from: new Date(midnight.getTime() - 6 * 86_400_000), to: now, label: 'in the last 7 days' };
  return { from: midnight, to: now, label: 'today' };
}

function totals(spans: ActivitySpan[], key: (s: ActivitySpan) => string | null, from: Date, to: Date): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const s of spans) {
    const k = key(s);
    if (k) m.set(k, (m.get(k) ?? 0) + spanMs(s, from, to, SAMPLE_MS));
  }
  return [...m].filter(([, ms]) => ms >= 60_000).sort((a, b) => b[1] - a[1]);
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export const activityTools = [
  defineTool({
    name: 'activity_summary',
    group,
    description:
      'What the user worked on (from the private, local activity journal of focused windows): time per app, website or project ' +
      'for today, yesterday or the last week. Use for "what did I work on yesterday?", recaps, and "where did my day go?".',
    input: z.object({ range: z.enum(['today', 'yesterday', 'week']).default('today'), by: z.enum(['app', 'project', 'site']).default('app') }),
    risk: 'safe',
    async run({ range, by }, ctx) {
      if (!ctx.activity) throw new ToolError('The activity journal is turned off (ACTIVITY_JOURNAL=false).');
      const { from, to, label } = rangeOf(range);
      const spans = ctx.activity.between(from, to);
      if (!spans.length) return `Nothing recorded ${label} yet.`;
      const total = spans.reduce((s, x) => s + spanMs(x, from, to, SAMPLE_MS), 0);
      const key = by === 'project' ? (s: ActivitySpan) => s.project : by === 'site' ? (s: ActivitySpan) => (/(chrome|chromium|firefox|brave|vivaldi)/i.test(s.app) ? s.detail : null) : (s: ActivitySpan) => s.app;
      const rows = totals(spans, key, from, to).slice(0, 10);
      const head = `Active ${label}: ${formatDuration(total)} at the laptop, from ${time(spans[0]!.start)} to ${time(spans.at(-1)!.end)}.`;
      if (!rows.length) return `${head}\nNo ${by === 'project' ? 'projects' : by === 'site' ? 'websites' : 'apps'} with more than a minute.`;
      const extra = by === 'app' ? `\nTop sites: ${totals(spans, (s) => (/(chrome|chromium|firefox|brave|vivaldi)/i.test(s.app) ? s.detail : null), from, to).slice(0, 4).map(([k, ms]) => `${k} ${formatDuration(ms)}`).join(', ') || 'none'}` : '';
      return `${head}\n${rows.map(([k, ms]) => `- ${k}: ${formatDuration(ms)}`).join('\n')}${extra}`;
    },
  }),

  defineTool({
    name: 'time_on',
    group,
    description: 'How long the user spent on one app, website or project (e.g. "YouTube", "VS Code", "caliiber") today, yesterday or this week.',
    input: z.object({ name: z.string().min(1).max(100), range: z.enum(['today', 'yesterday', 'week']).default('today') }),
    risk: 'safe',
    async run({ name, range }, ctx) {
      if (!ctx.activity) throw new ToolError('The activity journal is turned off (ACTIVITY_JOURNAL=false).');
      const { from, to, label } = rangeOf(range);
      const q = name.toLowerCase();
      const hits = ctx.activity.between(from, to).filter((s) => [s.app, s.detail, s.project ?? ''].some((v) => v.toLowerCase().includes(q)));
      const ms = hits.reduce((sum, s) => sum + spanMs(s, from, to, SAMPLE_MS), 0);
      if (!hits.length) return `No time on ${name} ${label}.`;
      return `${formatDuration(ms)} on ${name} ${label}, in ${hits.length} stretch${hits.length === 1 ? '' : 'es'}, the last ending at ${time(hits.at(-1)!.end)}.`;
    },
  }),
];
