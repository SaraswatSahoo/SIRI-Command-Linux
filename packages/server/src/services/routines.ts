import { randomUUID } from 'node:crypto';
import type { Routine, RoutineStep } from '@siri-command/shared';
import { nowIso, type DB } from '../db.js';

interface Row {
  id: string;
  name: string;
  description: string;
  triggers_json: string;
  steps_json: string;
  created_at: string;
  updated_at: string;
}

const toRoutine = (r: Row): Routine => ({
  id: r.id,
  name: r.name,
  description: r.description,
  triggers: JSON.parse(r.triggers_json) as string[],
  steps: JSON.parse(r.steps_json) as RoutineStep[],
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Starter routines, created once. Users can edit/delete them or ask JARVIS to make new ones. */
export const PRESET_ROUTINES: Array<Omit<Routine, 'id' | 'createdAt' | 'updatedAt'>> = [
  {
    name: 'coding mode',
    description: 'Opens VS Code, a terminal and GitHub.',
    triggers: ["I'm going to code", 'start coding', 'dev mode'],
    steps: [
      { tool: 'launch_app', input: { name: 'Visual Studio Code' }, delayMs: 1500 },
      { tool: 'launch_app', input: { name: 'terminal' }, delayMs: 800 },
      { tool: 'open_url', input: { url: 'https://github.com' } },
    ],
  },
  {
    name: 'focus mode',
    description: 'Pauses notifications and media so you can concentrate.',
    triggers: ['focus mode', 'I need to focus', 'do not disturb'],
    steps: [
      { tool: 'do_not_disturb', input: { enabled: true } },
      { tool: 'media_control', input: { action: 'pause' } },
    ],
  },
  {
    name: 'good night',
    description: 'Pauses media, enables night light, dims the screen and turns notifications off.',
    triggers: ['good night', "I'm going to sleep"],
    steps: [
      { tool: 'media_control', input: { action: 'pause' } },
      { tool: 'night_light', input: { enabled: true } },
      { tool: 'set_brightness', input: { level: 15 } },
      { tool: 'do_not_disturb', input: { enabled: true } },
    ],
  },
];

export class RoutineStore {
  constructor(private readonly db: DB) {}

  seedPresets(): void {
    const seeded = this.db.prepare("SELECT value FROM settings WHERE key = 'routines_seeded'").get();
    if (seeded) return;
    for (const r of PRESET_ROUTINES) {
      if (!this.findByName(r.name)) this.save(r);
    }
    this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('routines_seeded', '1')").run();
  }

  list(): Routine[] {
    return (this.db.prepare('SELECT * FROM routines ORDER BY name').all() as unknown as Row[]).map(toRoutine);
  }

  findByName(name: string): Routine | undefined {
    const row = this.db.prepare('SELECT * FROM routines WHERE name = ? COLLATE NOCASE').get(name.trim()) as Row | undefined;
    return row ? toRoutine(row) : undefined;
  }

  get(id: string): Routine | undefined {
    const row = this.db.prepare('SELECT * FROM routines WHERE id = ?').get(id) as Row | undefined;
    return row ? toRoutine(row) : undefined;
  }

  /** Creates or replaces (by name). */
  save(r: Omit<Routine, 'id' | 'createdAt' | 'updatedAt'>): Routine {
    const ts = nowIso();
    const existing = this.findByName(r.name);
    if (existing) {
      this.db
        .prepare('UPDATE routines SET description = ?, triggers_json = ?, steps_json = ?, updated_at = ? WHERE id = ?')
        .run(r.description, JSON.stringify(r.triggers), JSON.stringify(r.steps), ts, existing.id);
      return this.get(existing.id)!;
    }
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO routines (id, name, description, triggers_json, steps_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, r.name.trim(), r.description, JSON.stringify(r.triggers), JSON.stringify(r.steps), ts, ts);
    return this.get(id)!;
  }

  remove(id: string): boolean {
    return this.db.prepare('DELETE FROM routines WHERE id = ?').run(id).changes > 0;
  }
}
