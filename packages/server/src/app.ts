import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Services } from './container.js';
import { requireApiKey } from './api/auth.js';
import { apiRoutes, errorHandler, publicRoutes } from './api/routes.js';
import { REPO_ROOT } from './config.js';
import { mcpRouter } from './api/mcp.js';
import { phoneRouter } from './api/phone.js';

export function allowedOrigins(config: Services['config']): string[] {
  return config.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function createApp(services: Services, dashboardDir = resolve(REPO_ROOT, 'packages/dashboard/dist')): express.Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind Tailscale serve or a reverse proxy, trust only the loopback hop.
  app.set('trust proxy', 'loopback');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          imgSrc: ["'self'", 'data:'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          upgradeInsecureRequests: null,
        },
      },
      // Served over plain HTTP on the LAN/Tailscale; don't force HTTPS.
      strictTransportSecurity: false,
      crossOriginOpenerPolicy: false,
    }),
  );

  const origins = allowedOrigins(services.config);
  app.use(
    '/api',
    cors({
      // Requests without an Origin (Siri, curl, the voice client) are allowed; auth still applies.
      origin: (origin, cb) => cb(null, !origin || origins.includes(origin)),
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key'],
      maxAge: 600,
    }),
  );

  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: services.config.RATE_LIMIT_PER_MINUTE,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many requests, slow down a little.' },
    }),
  );

  // Tool endpoint for the Claude Code backend (per-run token + API key).
  if (services.claudeCode) app.use('/mcp', express.json({ limit: '1mb' }));
  if (services.claudeCode) app.use(mcpRouter(services.registry, services.claudeCode, services.config.SIRI_API_KEY));

  // Phone extras first: /api/share reads its own (large, raw) body.
  app.use('/api', phoneRouter(services));
  app.use('/api', express.json({ limit: '256kb' }));
  app.use('/api', express.text({ type: 'text/plain', limit: '64kb' }));

  app.use('/api', publicRoutes(services));
  app.use('/api', requireApiKey(services.config.SIRI_API_KEY), apiRoutes(services));
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Unknown API route' });
  });

  // Serve the built dashboard (pnpm build) from the same port.
  if (existsSync(resolve(dashboardDir, 'index.html'))) {
    app.use(express.static(dashboardDir, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api|socket\.io).*/, (_req, res) => {
      res.sendFile(resolve(dashboardDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.type('text/plain').send(`${services.config.ASSISTANT_NAME} is running. Build the dashboard with "pnpm build" to use it here.`);
    });
  }

  app.use(errorHandler);
  return app;
}
