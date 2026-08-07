import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { PowerShellExecutor } from './powershell.js';
import { WindowsApps } from './apps.js';
import { WindowsSystem } from './system.js';
import { WindowsMedia } from './media.js';
import { WindowsDisplay } from './display.js';

export class WindowsPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'windows-plugin',
    name: 'Windows System Controls',
    version: '1.0.0',
    description: 'System-level integration for Windows via PowerShell',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'win_launch_app', description: 'Launch application' },
    { name: 'win_close_app', description: 'Close application' },
    { name: 'win_lock', description: 'Lock screen' },
    { name: 'win_shutdown', description: 'Shutdown' },
    { name: 'win_restart', description: 'Restart' },
    { name: 'win_sleep', description: 'Sleep' },
    { name: 'win_brightness_set', description: 'Brightness' },
    { name: 'win_get_battery', description: 'Get battery status' },
    { name: 'win_minimize_all', description: 'Minimize all windows' }
  ];

  private ps!: PowerShellExecutor;
  private apps!: WindowsApps;
  private system!: WindowsSystem;
  private media!: WindowsMedia;
  private display!: WindowsDisplay;

  async initialize(context: PluginContext): Promise<void> {
    this.ps = new PowerShellExecutor(context.shell);
    this.apps = new WindowsApps(this.ps);
    this.system = new WindowsSystem(this.ps);
    this.media = new WindowsMedia(this.ps);
    this.display = new WindowsDisplay(this.ps);
  }

  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    try {
      switch (action) {
        case 'win_launch_app': await this.apps.launchApp(params.app as string); break;
        case 'win_close_app': await this.apps.closeApp(params.app as string); break;
        case 'win_lock': await this.system.lock(); break;
        case 'win_shutdown': await this.system.shutdown(); break;
        case 'win_restart': await this.system.restart(); break;
        case 'win_sleep': await this.system.sleep(); break;
        case 'win_get_battery': {
          const battery = await this.system.getBatteryStatus();
          return { success: true, data: battery };
        }
        case 'win_minimize_all': await this.system.minimizeAllWindows(); break;
        case 'win_brightness_set': await this.display.setBrightness(params.level as number); break;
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
