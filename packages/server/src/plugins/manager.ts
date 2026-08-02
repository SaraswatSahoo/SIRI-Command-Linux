import type { IPlugin, PluginContext } from '../core/interfaces/plugin.js';
import type { ExecutionResult, PluginHealthStatus } from '@siri-command/shared';
import { PluginRegistry } from './registry.js';

export class PluginManager {
  private registry: PluginRegistry;
  private context: PluginContext;

  constructor(registry: PluginRegistry, context: PluginContext) {
    this.registry = registry;
    this.context = context;
  }

  public async register(plugin: IPlugin): Promise<void> {
    this.registry.register(plugin);
    try {
      await plugin.initialize(this.context);
      this.context.logger.info(`Initialized plugin: ${plugin.metadata.name}`);
    } catch (error) {
      this.context.logger.error(`Failed to initialize plugin ${plugin.metadata.name}:`, error);
    }
  }

  /**
   * Load and initialize all registered plugins
   */
  public async initializeAll(): Promise<void> {
    const plugins = this.registry.getEnabledPlugins();
    for (const plugin of plugins) {
      try {
        await plugin.initialize(this.context);
        this.context.logger.info(`Initialized plugin: ${plugin.metadata.name}`);
      } catch (error) {
        this.context.logger.error(`Failed to initialize plugin ${plugin.metadata.name}:`, error);
      }
    }
  }

  /**
   * Execute a plugin action with error handling and logging.
   * Supports both executeAction(action, params) and executeAction(pluginId, action, params).
   */
  public async executeAction(
    actionOrPluginId: string,
    actionOrParams: any,
    maybeParams?: Record<string, unknown>
  ): Promise<ExecutionResult> {
    let action = actionOrPluginId;
    let params = actionOrParams;

    // Handle 3-argument invocation: executeAction(pluginId, action, params)
    if (typeof actionOrParams === 'string' && maybeParams !== undefined) {
      action = actionOrParams;
      params = maybeParams;
    }

    const plugin = this.registry.getPluginForAction(action);
    if (!plugin) {
      this.context.logger.error(`No enabled plugin found for capability action: ${action}`);
      return {
        success: false,
        error: `No enabled plugin found for action: ${action}`,
      };
    }

    this.context.logger.info(`Executing action ${action} via ${plugin.metadata.name}`);
    try {
      const result = await plugin.execute(action, params || {});
      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.context.logger.error(`Error executing ${action}: ${errorMessage}`);
      return {
        success: false,
        error: errorMessage,
      };
    }
  }

  /**
   * Graceful shutdown of all plugins
   */
  public async shutdownAll(): Promise<void> {
    const plugins = this.registry.getEnabledPlugins();
    for (const plugin of plugins) {
      try {
        await plugin.shutdown();
        this.context.logger.info(`Shut down plugin: ${plugin.metadata.name}`);
      } catch (error) {
        this.context.logger.error(`Error shutting down plugin ${plugin.metadata.name}:`, error);
      }
    }
  }

  /**
   * Check health of all plugins
   */
  public async healthCheckAll(): Promise<Record<string, PluginHealthStatus>> {
    const healthStats: Record<string, PluginHealthStatus> = {};
    const plugins = this.registry.getEnabledPlugins();
    
    for (const plugin of plugins) {
      try {
        healthStats[plugin.metadata.id] = await plugin.healthCheck();
      } catch (error) {
        healthStats[plugin.metadata.id] = {
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
        };
      }
    }
    
    return healthStats;
  }
}
