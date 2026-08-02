import { Router } from 'express';
import type { PluginRegistry } from '../../plugins/registry.js';
import type { PluginManager } from '../../plugins/manager.js';

export const createPluginRouter = (registry: PluginRegistry, manager: PluginManager): import('express').Router => {
  const router = Router();

  router.get('/', (req, res) => {
    res.json(registry.getPluginInfo());
  });

  router.post('/:id/toggle', async (req, res, next) => {
    try {
      const { id } = req.params;
      const { enabled } = req.body;
      registry.togglePlugin(id, Boolean(enabled));
      res.json({ success: true, plugins: registry.getPluginInfo() });
    } catch (e) {
      next(e);
    }
  });

  return router;
};
