import { Router } from 'express';
import type { DeviceService } from '../../services/device-service.js';

export const createDeviceRouter = (deviceService: DeviceService): import("express").Router => {
  const router = Router();
  router.get('/', async (req, res, next) => {
    try {
      res.json(await deviceService.getDevices());
    } catch (e) { next(e); }
  });
  return router;
};
