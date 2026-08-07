import { createServer } from 'http';
import { loadConfig } from './config/env.js';
import { createLogger } from './utils/logger.js';
import { createApp } from './app.js';
import { setupWebSocket } from './api/websocket.js';
import { Database } from './database/index.js';
import { SafeShellExecutor } from './utils/shell.js';
import { PlatformInfo } from './utils/platform.js';

// AI Providers
import { GeminiProvider } from './ai/providers/gemini.js';
import { OpenAIProvider } from './ai/providers/openai.js';
import { OllamaProvider } from './ai/providers/ollama.js';
import { AIEngine } from './ai/engine.js';
import type { IAIProvider } from './core/interfaces/ai-provider.js';

// Services
import { CommandService } from './services/command-service.js';
import { DeviceService } from './services/device-service.js';
import { HistoryService } from './services/history-service.js';
import { MonitoringService } from './services/monitoring-service.js';

// Repositories
import { CommandHistoryRepository } from './database/repositories/command-history.js';
import { DeviceRepository } from './database/repositories/devices.js';
import { WorkflowRepository } from './database/repositories/workflows.js';
import { SettingsRepository } from './database/repositories/settings.js';

// Plugins
import { PluginRegistry } from './plugins/registry.js';
import { PluginManager } from './plugins/manager.js';

const log = createLogger('server');

/**
 * Bootstrap and start the SIRI Command server.
 */
async function bootstrap(): Promise<void> {
  log.info('🚀 Starting SIRI Command Server...');

  // 1. Load configuration
  const config = loadConfig();
  log.info({ port: config.SERVER_PORT, env: config.NODE_ENV, aiProvider: config.AI_PROVIDER }, 'Configuration loaded');

  // 2. Initialize platform detection
  const platform = new PlatformInfo();
  const platformDetails = await platform.getInfo();
  log.info(
    {
      os: platformDetails.os,
      de: platformDetails.desktopEnvironment,
      display: platformDetails.displayServer,
      browser: platformDetails.browser,
      terminal: platformDetails.terminal,
    },
    'Platform detected',
  );

  // 3. Initialize shell executor
  const shell = new SafeShellExecutor();

  // 4. Initialize database
  const db = new Database();
  await db.migrate();
  log.info('Database initialized');

  // 5. Create repositories
  const historyRepo = new CommandHistoryRepository(db.db);
  const deviceRepo = new DeviceRepository(db.db);
  const workflowRepo = new WorkflowRepository(db.db);
  const settingsRepo = new SettingsRepository(db.db);

  // 6. Initialize AI engine
  let aiProvider: IAIProvider;
  switch (config.AI_PROVIDER) {
    case 'openai':
      aiProvider = new OpenAIProvider();
      break;
    case 'ollama':
      aiProvider = new OllamaProvider();
      break;
    case 'gemini':
    default:
      aiProvider = new GeminiProvider();
      break;
  }
  const aiEngine = new AIEngine(aiProvider);
  log.info({ provider: aiProvider.name }, 'AI engine initialized');

  // 7. Initialize plugin system
  const pluginRegistry = new PluginRegistry();
  const pluginContext = { logger: log, shell, config, platform: platformDetails };
  const pluginManager = new PluginManager(pluginRegistry, pluginContext);

  // Load plugins dynamically based on OS and initialize them
  await loadPlugins(pluginManager, platformDetails.os);
  await pluginManager.initializeAll();
  log.info({ count: pluginRegistry.getEnabledPlugins().length }, 'Plugins initialized & ready');

  // 8. Initialize services
  const commandService = new CommandService(
    aiEngine,
    historyRepo,
    pluginManager,
    pluginRegistry,
    platformDetails,
  );
  const deviceService = new DeviceService(deviceRepo);
  const historyService = new HistoryService(historyRepo);
  const monitoringService = new MonitoringService();

  // Register this device
  await deviceService.registerLocal(platformDetails);

  const services = {
    commandService,
    deviceService,
    historyService,
    monitoringService,
    pluginRegistry,
    pluginManager,
    workflowRepo,
    settingsRepo,
    config,
    db: db.db,
  };

  // 9. Create Express app and HTTP server
  const app = createApp(services);
  const server = createServer(app);

  // 10. Setup WebSocket
  const io = setupWebSocket(server);
  commandService.setWebSocket(io);
  monitoringService.setWebSocket(io);

  // 11. Start server
  server.listen(config.SERVER_PORT, '0.0.0.0', () => {
    log.info(`✅ Server running on http://0.0.0.0:${config.SERVER_PORT}`);
    log.info(`📊 Dashboard: http://localhost:5173`);
    log.info(`🤖 AI Provider: ${aiProvider.name}`);
    log.info(`🖥️  Platform: ${platformDetails.os} / ${platformDetails.desktopEnvironment}`);
    log.info(`🌐 Browser: ${platformDetails.browser}`);
  });

  // 12. Graceful shutdown
  const shutdown = async () => {
    log.info('Shutting down gracefully...');
    await pluginManager.shutdownAll();
    server.close();
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

/**
 * Load plugins based on the current operating system.
 */
async function loadPlugins(manager: PluginManager, os: string): Promise<void> {
  try {
    const { BrowserPlugin } = await import('./plugins/browser/index.js');
    await manager.register(new BrowserPlugin());
  } catch (e) {
    log.warn({ error: e }, 'Failed to load browser plugin');
  }

  try {
    const { MediaPlugin } = await import('./plugins/media/index.js');
    await manager.register(new MediaPlugin());
  } catch (e) {
    log.warn({ error: e }, 'Failed to load media plugin');
  }

  try {
    const { DevToolsPlugin } = await import('./plugins/dev-tools/index.js');
    await manager.register(new DevToolsPlugin());
  } catch (e) {
    log.warn({ error: e }, 'Failed to load dev-tools plugin');
  }

  try {
    const { WorkflowPlugin } = await import('./plugins/workflows/index.js');
    await manager.register(new WorkflowPlugin());
  } catch (e) {
    log.warn({ error: e }, 'Failed to load workflow plugin');
  }

  try {
    const { FileManagerPlugin } = await import('./plugins/file-manager/index.js');
    await manager.register(new FileManagerPlugin());
  } catch (e) {
    log.warn({ error: e }, 'Failed to load file-manager plugin');
  }

  try {
    const { HomeAssistantPlugin } = await import('./plugins/home-assistant/index.js');
    await manager.register(new HomeAssistantPlugin());
  } catch (e) {
    log.warn({ error: e }, 'Failed to load home-assistant plugin');
  }

  // OS-specific plugins
  if (os === 'linux') {
    try {
      const { LinuxPlugin } = await import('./plugins/linux/index.js');
      await manager.register(new LinuxPlugin());
    } catch (e) {
      log.warn({ error: e }, 'Failed to load linux plugin');
    }

    try {
      const { PackageManagerPlugin } = await import('./plugins/package-manager/index.js');
      await manager.register(new PackageManagerPlugin());
    } catch (e) {
      log.warn({ error: e }, 'Failed to load package-manager plugin');
    }
  }

  if (os === 'windows') {
    try {
      const { WindowsPlugin } = await import('./plugins/windows/index.js');
      await manager.register(new WindowsPlugin());
    } catch (e) {
      log.warn({ error: e }, 'Failed to load windows plugin');
    }
  }
}

// Start the server
bootstrap().catch((err) => {
  log.error({ err }, 'Failed to start server');
  process.exit(1);
});
