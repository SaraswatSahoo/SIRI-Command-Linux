import { Router } from 'express';
import type { HistoryService } from '../../services/history-service.js';
import type { CommandService } from '../../services/command-service.js';

export const createHistoryRouter = (
  historyService: HistoryService,
  commandService?: CommandService
): import('express').Router => {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      res.json(await historyService.getHistory());
    } catch (e) {
      next(e);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const item = await historyService.getHistoryItem(req.params.id);
      if (!item) {
        res.status(404).json({ error: 'History item not found' });
        return;
      }
      res.json(item);
    } catch (e) {
      next(e);
    }
  });

  router.post('/:id/replay', async (req, res, next) => {
    try {
      const item = await historyService.getHistoryItem(req.params.id);
      if (!item) {
        res.status(404).json({ error: 'History item not found' });
        return;
      }

      if (commandService) {
        const result = await commandService.processCommand({
          command: item.command,
          source: 'dashboard',
        });
        res.json(result);
        return;
      }
      res.json({ success: true, replayedCommand: item.command });
    } catch (e) {
      next(e);
    }
  });

  return router;
};
