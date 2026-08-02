import type { Database } from 'better-sqlite3';
import type { CommandHistoryEntry } from '@siri-command/shared';

export class CommandHistoryRepository {
  constructor(private db: Database) {}

  create(entry: CommandHistoryEntry) {
    const stmt = this.db.prepare(
      `INSERT INTO command_history (id, command, source, target_os, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    stmt.run(entry.id, entry.command, entry.source, entry.targetOS, entry.status, entry.createdAt);
  }

  update(id: string, updates: Partial<CommandHistoryEntry>) {
    if (updates.status && updates.completedAt) {
      const stmt = this.db.prepare(
        `UPDATE command_history SET status = ?, completed_at = ?, execution_time_ms = ?, result_json = ?, voice_response = ? WHERE id = ?`
      );
      stmt.run(
        updates.status,
        updates.completedAt,
        updates.executionTimeMs,
        JSON.stringify(updates.result),
        updates.voiceResponse,
        id
      );
    }
  }

  findById(id: string): any {
    return this.db.prepare(`SELECT * FROM command_history WHERE id = ?`).get(id);
  }

  findAll(limit = 50, offset = 0) {
    return this.db.prepare(`SELECT * FROM command_history ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(limit, offset);
  }

  getRecent(limit: number): any[] {
    return this.findAll(limit, 0) as any[];
  }
}
