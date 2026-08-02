import type { IPlugin } from '../core/interfaces/plugin.js';
import type { PluginCapability, PluginInfo } from '@siri-command/shared';

export class PluginRegistry {
  private plugins: Map<string, IPlugin> = new Map();
  private enabledPlugins: Set<string> = new Set();
  private capabilityMap: Map<string, string> = new Map();

  /**
   * Register a plugin with the registry
   */
  public register(plugin: IPlugin): void {
    const { id } = plugin.metadata;
    this.plugins.set(id, plugin);
    this.enabledPlugins.add(id);

    // Index capabilities
    for (const capability of plugin.capabilities) {
      this.capabilityMap.set(capability.name, id);
    }
  }

  /**
   * Find plugin that handles an action
   */
  public getPluginForAction(action: string): IPlugin | undefined {
    const pluginId = this.capabilityMap.get(action);
    if (!pluginId) return undefined;
    if (!this.enabledPlugins.has(pluginId)) return undefined;
    
    return this.plugins.get(pluginId);
  }

  /**
   * Return all registered capabilities (for AI prompt)
   */
  public getAllCapabilities(): PluginCapability[] {
    const capabilities: PluginCapability[] = [];
    for (const pluginId of this.enabledPlugins) {
      const plugin = this.plugins.get(pluginId);
      if (plugin) {
        capabilities.push(...plugin.capabilities);
      }
    }
    return capabilities;
  }

  /**
   * Return enabled plugins
   */
  public getEnabledPlugins(): IPlugin[] {
    const enabled: IPlugin[] = [];
    for (const id of this.enabledPlugins) {
      const plugin = this.plugins.get(id);
      if (plugin) enabled.push(plugin);
    }
    return enabled;
  }

  /**
   * Toggle plugin state
   */
  public togglePlugin(id: string, enabled: boolean): void {
    if (!this.plugins.has(id)) {
      throw new Error(`Plugin ${id} not found`);
    }
    if (enabled) {
      this.enabledPlugins.add(id);
    } else {
      this.enabledPlugins.delete(id);
    }
  }

  /**
   * Return PluginInfo[] for API
   */
  public getPluginInfo(): PluginInfo[] {
    const info: PluginInfo[] = [];
    for (const [id, plugin] of this.plugins.entries()) {
      info.push({
        id,
        name: plugin.metadata.name,
        version: plugin.metadata.version,
        description: plugin.metadata.description,
        enabled: this.enabledPlugins.has(id),
        capabilities: plugin.capabilities,
        health: { status: 'healthy' }
      });
    }
    return info;
  }
}
