import type { AuditEntry, CommandResponse, CommandSource, HistoryEntry, ActionRecord } from '@siri-command/shared';
import { nowIso, type DB } from '../db.js';

interface HistoryRow {
  id: string;
  session_id: string;
  source: string;
  command: string;
  reply: string;
  status: string;
  handled_by: string;
  actions_json: string;
  execution_time_ms: number;
  created_at: string;
}

interface AuditRow {
  id: number;
  timestamp: string;
  session_id: string;
  tool: string;
  input_json: string;
  ok: number;
  summary: string;
  duration_ms: number;
}

export class HistoryStore {
  constructor(private readonly db: DB) {}

  record(command: string, source: CommandSource, res: CommandResponse): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO history (id, session_id, source, command, reply, status, handled_by, actions_json, execution_time_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(res.id, res.sessionId, source, command, res.reply, res.status, res.handledBy, JSON.stringify(res.actions), res.executionTimeMs, res.timestamp);
    // Keep the table bounded.
    this.db.prepare('DELETE FROM history WHERE id IN (SELECT id FROM history ORDER BY created_at DESC LIMIT -1 OFFSET 5000)').run();
  }

  list(limit = 100, offset = 0): HistoryEntry[] {
    const rows = this.db.prepare('SELECT * FROM history ORDER BY created_at DESC LIMIT ? OFFSET ?').all(limit, offset) as unknown as HistoryRow[];
    return rows.map(toEntry);
  }

  get(id: string): HistoryEntry | undefined {
    const row = this.db.prepare('SELECT * FROM history WHERE id = ?').get(id) as HistoryRow | undefined;
    return row ? toEntry(row) : undefined;
  }

  audit(sessionId: string, action: ActionRecord): void {
    this.db
      .prepare('INSERT INTO audit_log (timestamp, session_id, tool, input_json, ok, summary, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(nowIso(), sessionId, action.tool, JSON.stringify(action.input), action.ok ? 1 : 0, action.summary, action.durationMs);
    this.db.prepare('DELETE FROM audit_log WHERE id IN (SELECT id FROM audit_log ORDER BY id DESC LIMIT -1 OFFSET 20000)').run();
  }

  auditLog(limit = 200): AuditEntry[] {
    const rows = this.db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit) as unknown as AuditRow[];
    return rows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      sessionId: r.session_id,
      tool: r.tool,
      input: JSON.parse(r.input_json) as Record<string, unknown>,
      ok: r.ok === 1,
      summary: r.summary,
      durationMs: r.duration_ms,
    }));
  }
}

function toEntry(r: HistoryRow): HistoryEntry {
  return {
    id: r.id,
    sessionId: r.session_id,
    source: r.source as CommandSource,
    command: r.command,
    reply: r.reply,
    status: r.status as HistoryEntry['status'],
    handledBy: r.handled_by as HistoryEntry['handledBy'],
    actions: JSON.parse(r.actions_json) as ActionRecord[],
    executionTimeMs: r.execution_time_ms,
    createdAt: r.created_at,
  };
}
