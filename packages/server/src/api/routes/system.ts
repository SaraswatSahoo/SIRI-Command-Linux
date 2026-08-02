import { Router } from 'express';
import os from 'os';
import type { MonitoringService } from '../../services/monitoring-service.js';

export function getNetworkIps(): { lanIp: string; tailscaleIp: string | null; allIps: string[] } {
  const interfaces = os.networkInterfaces();
  const allIps: string[] = [];
  let lanIp = '127.0.0.1';
  let tailscaleIp: string | null = null;

  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        allIps.push(iface.address);

        // Check if Tailscale interface or 100.x.y.z IP range
        if (name.toLowerCase().includes('tailscale') || iface.address.startsWith('100.')) {
          tailscaleIp = iface.address;
        } else if (!iface.address.startsWith('127.') && lanIp === '127.0.0.1') {
          lanIp = iface.address;
        }
      }
    }
  }

  return { lanIp, tailscaleIp, allIps };
}

export const createSystemRouter = (monitoringService: MonitoringService): import('express').Router => {
  const router = Router();

  router.get('/metrics', async (req, res, next) => {
    try {
      res.json(await monitoringService.getSystemMetrics());
    } catch (e) {
      next(e);
    }
  });

  router.get('/info', (req, res) => {
    const ips = getNetworkIps();
    res.json({
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      lanIp: ips.lanIp,
      tailscaleIp: ips.tailscaleIp,
      allIps: ips.allIps,
      uptime: os.uptime(),
    });
  });

  return router;
};
