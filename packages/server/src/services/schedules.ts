import { randomUUID } from 'node:crypto';
import type { DB } from '../db.js';
import { nowIso } from '../db.js';
import { createLogger } from '../logger.js';

const log = createLogger('schedules');

export interface Schedule {
  id: string;
  name: string;
  /** "daily 09:00", "weekdays 8:30", "weekends 10:00", "mon,wed,fri 18:00" */
  spec: string;
  prompt: string;
  enabled: boolean;
  lastRun: string | null;
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export interface ParsedSpec {
  days: Set<number>;
  hour: number;
  minute: number;
}

/** Parses a schedule like "weekdays 9:00" or "mon,thu 18:30". Throws a readable error. */
export function parseSpec(spec: string): ParsedSpec {
  const m = /^\s*([a-z,\s]+?)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$/i.exec(spec);
  if (!m) throw new Error(`Couldn't understand "${spec}". Use e.g. "daily 09:00", "weekdays 8:30", "weekends 10am" or "mon,wed 18:00".`);
  let hour = Number(m[2]);
  const minute = Number(m[3] ?? 0);
  const ampm = m[4]?.toLowerCase();
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) throw new Error(`"${spec}" has an invalid time.`);
  const when = m[1]!.toLowerCase().replace(/\s+/g, '');
  let days: number[];
  if (when === 'daily' || when === 'everyday') days = [0, 1, 2, 3, 4, 5, 6];
  else if (when === 'weekdays') days = [1, 2, 3, 4, 5];
  else if (when === 'weekends') days = [0, 6];
  else {
    days = when.split(',').map((d) => {
      const i = DAYS.indexOf(d.slice(0, 3));
      if (i < 0) throw new Error(`Unknown day "${d}" in "${spec}".`);
      return i;
    });
  }
  return { days: new Set(days), hour, minute };
}

/** The minute key a schedule is due at for `now`, or null if it isn't due this minute. */
export function dueKey(spec: string, now: Date): string | null {
  const p = parseSpec(spec);
  if (!p.days.has(now.getDay()) || now.getHours() !== p.hour || now.getMinutes() !== p.minute) return null;
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()} ${p.hour}:${p.minute}`;
}

interface Row {
  id: string;
  name: string;
  spec: string;
  prompt: string;
  enabled: number;
  last_run: string | null;
}
const toSchedule = (r: Row): Schedule => ({ id: r.id, name: r.name, spec: r.spec, prompt: r.prompt, enabled: r.enabled === 1, lastRun: r.last_run });

export const PRESET_SCHEDULES: Array<Omit<Schedule, 'id' | 'lastRun'>> = [
  {
    name: 'morning briefing',
    spec: 'daily 09:00',
    enabled: true,
    prompt:
      'Give me my morning briefing, spoken, under 45 seconds: a warm good morning, the weather for my city if you know it (otherwise skip it and ask me once which city I am in), ' +
      "today's reminders, anything that finished or failed while I was away (list_jobs), laptop health only if something needs attention (battery, disk, failed services), " +
      'and three top news headlines.',
  },
  {
    name: 'evening recap',
    spec: 'daily 21:30',
    enabled: true,
    prompt:
      'Give me a short, friendly end-of-day recap, spoken, under 30 seconds: what I asked you to do today (recent_activity), anything still running, ' +
      "and tomorrow's reminders. If it was a long day, say something kind.",
  },
];

export class ScheduleStore {
  constructor(private readonly db: DB) {}

  seedPresets(): void {
    for (const p of PRESET_SCHEDULES) if (!this.findByName(p.name)) this.save(p);
  }

  list(): Schedule[] {
    return (this.db.prepare('SELECT * FROM schedules ORDER BY name').all() as unknown as Row[]).map(toSchedule);
  }

  findByName(name: string): Schedule | undefined {
    const r = this.db.prepare('SELECT * FROM schedules WHERE name = ?').get(name.trim()) as Row | undefined;
    return r ? toSchedule(r) : undefined;
  }

  save(s: Omit<Schedule, 'id' | 'lastRun'>): Schedule {
    parseSpec(s.spec);
    const existing = this.findByName(s.name);
    if (existing) {
      this.db.prepare('UPDATE schedules SET spec = ?, prompt = ?, enabled = ? WHERE id = ?').run(s.spec, s.prompt, s.enabled ? 1 : 0, existing.id);
      return this.findByName(s.name)!;
    }
    this.db
      .prepare('INSERT INTO schedules (id, name, spec, prompt, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID().slice(0, 8), s.name.trim(), s.spec, s.prompt, s.enabled ? 1 : 0, nowIso());
    return this.findByName(s.name)!;
  }

  setEnabled(name: string, enabled: boolean): boolean {
    return Number(this.db.prepare('UPDATE schedules SET enabled = ? WHERE name = ?').run(enabled ? 1 : 0, name.trim()).changes) > 0;
  }

  remove(name: string): boolean {
    return Number(this.db.prepare('DELETE FROM schedules WHERE name = ?').run(name.trim()).changes) > 0;
  }

  markRun(id: string, key: string): void {
    this.db.prepare('UPDATE schedules SET last_run = ? WHERE id = ?').run(key, id);
  }
}

/** Runs due schedules through the assistant and speaks (or pushes) the answer. */
export class ScheduleRunner {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly store: ScheduleStore,
    private readonly run: (s: Schedule) => Promise<void>,
  ) {}

  start(intervalMs = 20_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(now = new Date()): Promise<string[]> {
    const ran: string[] = [];
    for (const s of this.store.list()) {
      if (!s.enabled) continue;
      let key: string | null;
      try {
        key = dueKey(s.spec, now);
      } catch {
        continue;
      }
      if (!key || s.lastRun === key) continue;
      this.store.markRun(s.id, key);
      ran.push(s.name);
      log.info({ name: s.name }, 'Running schedule');
      try {
        await this.run(s);
      } catch (err) {
        log.error({ err, name: s.name }, 'Schedule failed');
      }
    }
    return ran;
  }
}
