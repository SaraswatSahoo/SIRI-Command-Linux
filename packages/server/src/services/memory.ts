import type { Memory } from '@siri-command/shared';
import { nowIso, type DB } from '../db.js';

interface Row {
  id: number;
  content: string;
  category: string;
  created_at: string;
  updated_at: string;
}

const toMemory = (r: Row): Memory => ({
  id: r.id,
  content: r.content,
  category: r.category,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const MEMORY_CATEGORIES = ['fact', 'preference', 'person', 'project', 'routine', 'feeling', 'other'] as const;

/** Long-term memory about the user, stored locally in SQLite with full-text search. */
export class MemoryStore {
  constructor(private readonly db: DB) {}

  add(content: string, category = 'fact'): { memory: Memory; duplicate: boolean } {
    const clean = content.trim().replace(/\s+/g, ' ');
    const existing = this.db
      .prepare('SELECT * FROM memories WHERE lower(content) = lower(?)')
      .get(clean) as Row | undefined;
    if (existing) return { memory: toMemory(existing), duplicate: true };
    const ts = nowIso();
    const info = this.db
      .prepare('INSERT INTO memories (content, category, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(clean, category, ts, ts);
    return { memory: this.get(Number(info.lastInsertRowid))!, duplicate: false };
  }

  update(id: number, content: string): Memory | undefined {
    const info = this.db
      .prepare('UPDATE memories SET content = ?, updated_at = ? WHERE id = ?')
      .run(content.trim(), nowIso(), id);
    return info.changes ? this.get(id) : undefined;
  }

  get(id: number): Memory | undefined {
    const row = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as Row | undefined;
    return row ? toMemory(row) : undefined;
  }

  remove(id: number): boolean {
    return this.db.prepare('DELETE FROM memories WHERE id = ?').run(id).changes > 0;
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM memories').get() as { n: number }).n;
  }

  list(limit = 500): Memory[] {
    return (this.db.prepare('SELECT * FROM memories ORDER BY updated_at DESC LIMIT ?').all(limit) as unknown as Row[]).map(toMemory);
  }

  search(query: string, limit = 10): Memory[] {
    const terms = (query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).slice(0, 12);
    if (terms.length === 0) return this.list(limit);
    // Quote each term so FTS syntax characters in user text can't break the query.
    const match = terms.map((t) => `"${t.replace(/"/g, '')}"*`).join(' OR ');
    try {
      const rows = this.db
        .prepare(
          `SELECT m.* FROM memories_fts f JOIN memories m ON m.id = f.rowid
           WHERE memories_fts MATCH ? ORDER BY bm25(memories_fts) LIMIT ?`,
        )
        .all(match, limit) as unknown as Row[];
      return rows.map(toMemory);
    } catch {
      const like = `%${terms[0]}%`;
      return (this.db.prepare('SELECT * FROM memories WHERE content LIKE ? LIMIT ?').all(like, limit) as unknown as Row[]).map(toMemory);
    }
  }

  /** Memories worth showing the model for this message: everything if small, otherwise relevant + recent. */
  contextFor(text: string): Memory[] {
    if (this.count() <= 40) return this.list(40);
    const byId = new Map<number, Memory>();
    for (const m of this.search(text, 12)) byId.set(m.id, m);
    for (const m of this.list(8)) byId.set(m.id, m);
    return [...byId.values()];
  }
}
