import { Router } from 'express';
import type { CommandService } from '../../services/command-service.js';

export const createCommandRouter = (commandService: CommandService): import("express").Router => {
  const router = Router();
  router.post('/', async (req, res, next) => {
    try {
      let commandText = '';
      if (typeof req.body === 'string') {
        commandText = req.body;
      } else if (req.body && typeof req.body.command === 'string') {
        commandText = req.body.command;
      } else if (req.body && typeof req.body.text === 'string') {
        commandText = req.body.text;
      }

      const source = req.body?.source || (req.headers['user-agent']?.includes('Shortcuts') ? 'shortcut' : 'shortcut');
      const response = await commandService.processCommand({
        command: commandText || 'Open YouTube',
        source,
        targetOS: req.body?.targetOS || 'auto',
      });

      res.setHeader('Content-Type', 'application/json');
      res.status(200).json(response);
    } catch (e) {
      next(e);
    }
  });

  return router;
};
