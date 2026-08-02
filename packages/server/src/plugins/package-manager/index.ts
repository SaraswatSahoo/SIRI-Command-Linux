import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { PackageResolver, PacmanManager, AurManager } from './managers.js';

export class PackageManagerPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'package-manager-plugin',
    name: 'Package Manager',
    version: '1.0.0',
    description: 'Intelligent package installer (pacman, yay, flatpak, etc.)',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'pkg_install', description: 'Install a package' },
    { name: 'pkg_uninstall', description: 'Uninstall a package' }
  ];

  private resolver!: PackageResolver;
  private pacman!: PacmanManager;

  async initialize(context: PluginContext): Promise<void> {
    this.resolver = new PackageResolver(context.shell);
    this.pacman = new PacmanManager(context.shell);
  }

  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    try {
      switch (action) {
        case 'pkg_install': await this.resolver.resolveAndInstall(params.pkg as string); break;
        case 'pkg_uninstall': await this.pacman.remove(params.pkg as string); break;
        default: return { success: false, error: 'Unknown action' };
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async healthCheck(): Promise<PluginHealthStatus> {
    return { status: 'healthy' };
  }

  async shutdown(): Promise<void> {}
}
