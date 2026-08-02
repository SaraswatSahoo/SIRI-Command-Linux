import { Router } from 'express';
import os from 'os';
import type { SettingsRepository } from '../../database/repositories/settings.js';
import type { AppConfig } from '../../config/env.js';
import { getNetworkIps } from './system.js';

export const createSettingsRouter = (settingsRepo: SettingsRepository, config: AppConfig): import('express').Router => {
  const router = Router();

  router.get('/', (req, res) => {
    const dbSettings = settingsRepo.getAll();
    const ips = getNetworkIps();
    res.json({
      aiProvider: dbSettings.aiProvider || config.AI_PROVIDER,
      aiModel: dbSettings.aiModel || config.GEMINI_MODEL,
      serverPort: config.SERVER_PORT,
      defaultTargetOS: config.DEFAULT_TARGET_OS,
      tailscaleEnabled: config.TAILSCALE_ENABLED,
      apiKey: config.SIRI_API_KEY ? '••••••••••••••••' : '',
      lanIp: ips.lanIp,
      tailscaleIp: ips.tailscaleIp,
      allIps: ips.allIps,
      ...dbSettings,
    });
  });

  router.put('/', (req, res, next) => {
    try {
      const updates = req.body || {};
      for (const [k, v] of Object.entries(updates)) {
        if (typeof v === 'string') {
          settingsRepo.set(k, v);
        }
      }
      res.json({ success: true, settings: settingsRepo.getAll() });
    } catch (e) {
      next(e);
    }
  });

  return router;
};
