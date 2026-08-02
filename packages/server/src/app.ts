import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { corsMiddleware } from './api/middleware/cors.js';
import { rateLimiter } from './api/middleware/rate-limit.js';
import { errorHandler } from './api/middleware/error-handler.js';
import { authMiddleware } from './api/middleware/auth.js';
import { createCommandRouter } from './api/routes/command.js';
import { healthRouter } from './api/routes/health.js';
import { createDeviceRouter } from './api/routes/devices.js';
import { createHistoryRouter } from './api/routes/history.js';
import { createPluginRouter } from './api/routes/plugins.js';
import { createWorkflowRouter } from './api/routes/workflows.js';
import { createSystemRouter } from './api/routes/system.js';
import { createSettingsRouter } from './api/routes/settings.js';
import { createLogsRouter } from './api/routes/logs.js';

export const createApp = (services: any): import('express').Application => {
  const app = express();

  app.use(helmet());
  app.use(compression());
  app.use(corsMiddleware);
  app.use(express.json());
  app.use(rateLimiter);

  // Routes
  app.use('/api/health', healthRouter);

  // Protected Routes
  app.use('/api', authMiddleware);
  app.use('/api/command', createCommandRouter(services.commandService));
  app.use('/api/devices', createDeviceRouter(services.deviceService));
  app.use('/api/history', createHistoryRouter(services.historyService, services.commandService));
  app.use('/api/plugins', createPluginRouter(services.pluginRegistry, services.pluginManager));
  app.use('/api/workflows', createWorkflowRouter(services.workflowRepo));
  app.use('/api/system', createSystemRouter(services.monitoringService));
  app.use('/api/settings', createSettingsRouter(services.settingsRepo, services.config));
  app.use('/api/logs', createLogsRouter(services.db));

  app.use(errorHandler);

  return app;
};
