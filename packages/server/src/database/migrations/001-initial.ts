import { Database } from 'better-sqlite3';

export function runMigration(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS command_history (
      id TEXT PRIMARY KEY,
      command TEXT NOT NULL,
      source TEXT NOT NULL,
      target_os TEXT NOT NULL,
      status TEXT NOT NULL,
      voice_response TEXT,
      result_json TEXT,
      execution_time_ms INTEGER,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      hostname TEXT NOT NULL,
      os TEXT NOT NULL,
      os_version TEXT NOT NULL,
      desktop_env TEXT NOT NULL,
      architecture TEXT NOT NULL,
      ip_address TEXT,
      tailscale_ip TEXT,
      status TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      capabilities_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      triggers_json TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS plugin_config (
      plugin_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      config_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      source_ip TEXT,
      user_agent TEXT,
      details_json TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );
  `);
}
