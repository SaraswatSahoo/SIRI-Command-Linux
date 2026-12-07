import type { Reminder } from '@siri-command/shared';
import { nowIso, type DB } from '../db.js';
import type { Notifier } from './notifier.js';
import { createLogger } from '../logger.js';

const log = createLogger('reminders');

interface Row {
  id: number;
  message: string;
  due_at: string;
  created_at: string;
  fired_at: string | null;
  cancelled: number;
}

const toReminder = (r: Row): Reminder => ({
  id: r.id,
  message: r.message,
  dueAt: r.due_at,
  createdAt: r.created_at,
  firedAt: r.fired_at,
  cancelled: r.cancelled === 1,
});

export class ReminderService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DB,
    private readonly notifier: Notifier,
  ) {}

  create(message: string, dueAt: Date): Reminder {
    if (Number.isNaN(dueAt.getTime())) throw new Error('Invalid reminder time.');
    const info = this.db
      .prepare('INSERT INTO reminders (message, due_at, created_at) VALUES (?, ?, ?)')
      .run(message.trim(), dueAt.toISOString(), nowIso());
    return this.get(Number(info.lastInsertRowid))!;
  }

  get(id: number): Reminder | undefined {
    const row = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as Row | undefined;
    return row ? toReminder(row) : undefined;
  }

  upcoming(): Reminder[] {
    return (
      this.db
        .prepare('SELECT * FROM reminders WHERE fired_at IS NULL AND cancelled = 0 ORDER BY due_at')
        .all() as unknown as Row[]
    ).map(toReminder);
  }

  recent(limit = 50): Reminder[] {
    return (this.db.prepare('SELECT * FROM reminders ORDER BY due_at DESC LIMIT ?').all(limit) as unknown as Row[]).map(toReminder);
  }

  cancel(id: number): boolean {
    return this.db.prepare('UPDATE reminders SET cancelled = 1 WHERE id = ? AND fired_at IS NULL AND cancelled = 0').run(id).changes > 0;
  }

  start(intervalMs = 10_000): void {
    if (this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Fires every due reminder exactly once (also catches up on ones missed while the server was off). */
  async tick(now = new Date()): Promise<Reminder[]> {
    const due = this.db
      .prepare('SELECT * FROM reminders WHERE fired_at IS NULL AND cancelled = 0 AND due_at <= ? ORDER BY due_at')
      .all(now.toISOString()) as unknown as Row[];
    const fired: Reminder[] = [];
    for (const row of due) {
      // Claim it first so a slow notification can't cause a double fire.
      const claimed = this.db.prepare('UPDATE reminders SET fired_at = ? WHERE id = ? AND fired_at IS NULL').run(now.toISOString(), row.id);
      if (!claimed.changes) continue;
      const lateMin = Math.round((now.getTime() - new Date(row.due_at).getTime()) / 60_000);
      const text = lateMin > 5 ? `Reminder (from ${lateMin} minutes ago): ${row.message}` : `Reminder: ${row.message}`;
      try {
        await this.notifier.notify(text, 'reminder', 'critical');
      } catch (err) {
        log.error({ err }, 'Failed to deliver reminder');
      }
      fired.push(toReminder({ ...row, fired_at: now.toISOString() }));
    }
    return fired;
  }
}
