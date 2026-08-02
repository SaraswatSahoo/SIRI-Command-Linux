import DatabaseConstructor, { Database as SQLiteDatabase } from 'better-sqlite3';
import { env } from '../config/env.js';
import { createLogger } from '../utils/logger.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const log = createLogger('database');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export class Database {
  public db: SQLiteDatabase;

  constructor() {
    const dbDir = path.dirname(env.DB_PATH);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    this.db = new DatabaseConstructor(env.DB_PATH);
    this.db.pragma('journal_mode = WAL');
  }

  async migrate() {
    try {
      const { runMigration } = await import('./migrations/001-initial.js');
      runMigration(this.db);
      log.info('Database initialized and migrated');
    } catch (error) {
      log.error({ error }, 'Migration failed');
    }
  }

  close() {
    this.db.close();
  }
}
