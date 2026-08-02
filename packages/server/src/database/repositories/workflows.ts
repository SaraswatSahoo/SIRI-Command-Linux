import type { Database } from 'better-sqlite3';
import type { Workflow } from '@siri-command/shared';

export class WorkflowRepository {
  constructor(private db: Database) {}

  create(workflow: Workflow) {
    const stmt = this.db.prepare(
      `INSERT INTO workflows (id, name, description, triggers_json, steps_json, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    stmt.run(
      workflow.id,
      workflow.name,
      workflow.description || '',
      JSON.stringify(workflow.triggers || []),
      JSON.stringify(workflow.steps || []),
      workflow.enabled ? 1 : 0,
      workflow.createdAt || new Date().toISOString(),
      workflow.updatedAt || new Date().toISOString()
    );
    return workflow;
  }

  findAll() {
    const rows = this.db.prepare(`SELECT * FROM workflows ORDER BY created_at DESC`).all() as any[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      triggers: r.triggers_json ? JSON.parse(r.triggers_json) : [],
      steps: r.steps_json ? JSON.parse(r.steps_json) : [],
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  findById(id: string) {
    const r = this.db.prepare(`SELECT * FROM workflows WHERE id = ?`).get(id) as any;
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      triggers: r.triggers_json ? JSON.parse(r.triggers_json) : [],
      steps: r.steps_json ? JSON.parse(r.steps_json) : [],
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  update(id: string, updates: Partial<Workflow>) {
    const existing = this.findById(id);
    if (!existing) return null;
    const name = updates.name !== undefined ? updates.name : existing.name;
    const description = updates.description !== undefined ? updates.description : existing.description;
    const triggers = updates.triggers !== undefined ? JSON.stringify(updates.triggers) : JSON.stringify(existing.triggers);
    const steps = updates.steps !== undefined ? JSON.stringify(updates.steps) : JSON.stringify(existing.steps);
    const enabled = updates.enabled !== undefined ? (updates.enabled ? 1 : 0) : (existing.enabled ? 1 : 0);
    const updatedAt = new Date().toISOString();

    this.db.prepare(
      `UPDATE workflows SET name = ?, description = ?, triggers_json = ?, steps_json = ?, enabled = ?, updated_at = ? WHERE id = ?`
    ).run(name, description, triggers, steps, enabled, updatedAt, id);

    return this.findById(id);
  }

  delete(id: string): boolean {
    const info = this.db.prepare(`DELETE FROM workflows WHERE id = ?`).run(id);
    return info.changes > 0;
  }
}
