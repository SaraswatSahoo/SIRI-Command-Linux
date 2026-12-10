import { createServer } from 'node:http';
import { loadConfig, ConfigError } from './config.js';
import { logger } from './logger.js';
import { buildServices } from './container.js';
import { createApp, allowedOrigins } from './app.js';
import { attachSocket } from './api/socket.js';
import { VERSION } from './api/routes.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`\n${err.message}\n\nCopy .env.example to .env (or run "pnpm setup") and fix the values above.\n`);
      process.exit(1);
    }
    throw err;
  }
  logger.level = config.LOG_LEVEL;

  const services = buildServices(config);
  const app = createApp(services);
  const http = createServer(app);
  // Long Claude turns (web search, several tools) can take a while; Siri waits up to a few minutes.
  http.requestTimeout = 5 * 60_000;
  http.headersTimeout = 60_000;
  const io = attachSocket(http, services, allowedOrigins(config));

  services.reminders.start();
  if (config.BATTERY_ALERTS) services.battery.start();
  if (config.DISK_ALERTS) services.disk.start();
  if (config.SERVICE_ALERTS) services.servicesMonitor.start();
  if (config.DOCKER_ALERTS && services.exec.has('docker')) services.docker.start();
  services.presence.start();
  if (config.ACTIVITY_JOURNAL) services.activitySampler.start();
  if (config.SCHEDULES) services.scheduleRunner.start();

  http.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      logger.fatal(`Port ${config.SERVER_PORT} is already in use. Is ${config.ASSISTANT_NAME} already running? (systemctl --user status jarvis)`);
    } else {
      logger.fatal({ err }, 'HTTP server error');
    }
    process.exit(1);
  });

  http.listen(config.SERVER_PORT, config.HOST, () => {
    logger.info(
      {
        version: VERSION,
        url: `http://${config.HOST}:${config.SERVER_PORT}`,
        model: config.CLAUDE_MODEL,
        claude: services.agent.llmConfigured ? 'configured' : 'NOT configured (quick commands only)',
        tools: services.registry.names().length,
      },
      `${config.ASSISTANT_NAME} is online`,
    );
    // Surface sign-in/model problems early; re-check while there is one (e.g. after `ant auth login`).
    const check = async () => {
      const problem = await services.agent.checkConnection();
      if (problem) logger.warn(problem);
      return problem;
    };
    void check().then((problem) => {
      if (!problem) return;
      const timer = setInterval(() => {
        void check().then((p) => p || clearInterval(timer));
      }, 5 * 60_000);
      timer.unref();
    });
  });

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Shutting down');
    void io.close();
    http.close(() => {
      services.shutdown();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('unhandledRejection', (reason) => logger.error({ reason }, 'Unhandled promise rejection'));
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception');
    stop('uncaughtException');
  });
}

void main();
