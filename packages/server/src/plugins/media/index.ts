import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { PlayerctlManager } from './playerctl.js';

export class MediaPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'media-plugin',
    name: 'Media Controls',
    version: '1.0.0',
    description: 'Control media playback (MPRIS)',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'media_play', description: 'Play' },
    { name: 'media_pause', description: 'Pause' },
    { name: 'media_toggle', description: 'Play/pause toggle' },
    { name: 'media_next', description: 'Next track' },
    { name: 'media_previous', description: 'Previous track' },
    { name: 'media_current', description: 'Get current track info' }
  ];

  private playerctl!: PlayerctlManager;

  async initialize(context: PluginContext): Promise<void> {
    this.playerctl = new PlayerctlManager(context.shell);
  }

  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    try {
      switch (action) {
        case 'media_play': await this.playerctl.play(); break;
        case 'media_pause': await this.playerctl.pause(); break;
        case 'media_toggle': await this.playerctl.toggle(); break;
        case 'media_next': await this.playerctl.next(); break;
        case 'media_previous': await this.playerctl.previous(); break;
        case 'media_current': return { success: true, data: await this.playerctl.current() };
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
