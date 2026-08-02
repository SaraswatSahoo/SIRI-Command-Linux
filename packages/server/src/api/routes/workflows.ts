import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { WorkflowRepository } from '../../database/repositories/workflows.js';

export const createWorkflowRouter = (workflowRepo: WorkflowRepository): import('express').Router => {
  const router = Router();

  router.get('/', (req, res) => {
    res.json(workflowRepo.findAll());
  });

  router.post('/', (req, res, next) => {
    try {
      const { name, description, triggers, steps, enabled } = req.body;
      const workflow = {
        id: uuidv4(),
        name: name || 'New Workflow',
        description: description || '',
        triggers: Array.isArray(triggers) ? triggers : [],
        steps: Array.isArray(steps) ? steps : [],
        enabled: enabled !== undefined ? Boolean(enabled) : true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const created = workflowRepo.create(workflow);
      res.status(201).json(created);
    } catch (e) {
      next(e);
    }
  });

  router.put('/:id', (req, res, next) => {
    try {
      const updated = workflowRepo.update(req.params.id, req.body);
      if (!updated) {
        res.status(404).json({ error: 'Workflow not found' });
        return;
      }
      res.json(updated);
    } catch (e) {
      next(e);
    }
  });

  router.delete('/:id', (req, res, next) => {
    try {
      const success = workflowRepo.delete(req.params.id);
      if (!success) {
        res.status(404).json({ error: 'Workflow not found' });
        return;
      }
      res.json({ success: true, id: req.params.id });
    } catch (e) {
      next(e);
    }
  });

  return router;
};
