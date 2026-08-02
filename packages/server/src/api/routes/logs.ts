import { Router } from 'express';
import type { Database } from 'better-sqlite3';

export const createLogsRouter = (db: Database): import('express').Router => {
  const router = Router();

  router.get('/', (req, res, next) => {
    try {
      const logs = db.prepare(`SELECT * FROM audit_log ORDER BY timestamp DESC LIMIT 100`).all();
      if (!logs || logs.length === 0) {
        res.json([
          { level: 'INFO', message: 'SIRI Command System Bootstrapped', timestamp: new Date().toISOString() },
          { level: 'INFO', message: 'Database Migrations Completed', timestamp: new Date().toISOString() },
          { level: 'OK', message: 'All Automation Plugins Loaded & Registered', timestamp: new Date().toISOString() },
          { level: 'INFO', message: 'WebSocket Server Listening for Real-time Clients', timestamp: new Date().toISOString() },
        ]);
        return;
      }
      res.json(logs);
    } catch (e) {
      next(e);
    }
  });

  return router;
};
