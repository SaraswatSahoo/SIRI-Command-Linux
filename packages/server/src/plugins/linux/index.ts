import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { detectDesktopBackend } from './desktop/detector.js';
import type { DesktopBackend } from './desktop/base.js';
import { LinuxAudio } from './audio.js';
import { LinuxDisplay } from './display.js';
import { LinuxClipboard } from './clipboard.js';
import { LinuxScreenshot } from './screenshot.js';
import { LinuxNetwork } from './network.js';
import { LinuxBluetooth } from './bluetooth.js';
import { LinuxPower } from './power.js';
import { LinuxNotifications } from './notifications.js';

export class LinuxPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'linux-plugin',
    name: 'Linux System Controls',
    version: '1.0.0',
    description: 'System-level integration for Linux via Hyprland/wlroots and standard utilities',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'linux_launch_app', description: 'Launch any application' },
    { name: 'linux_close_app', description: 'Close an application' },
    { name: 'linux_switch_workspace', description: 'Switch to workspace N' },
    { name: 'linux_move_window', description: 'Move window to workspace' },
    { name: 'linux_focus_window', description: 'Focus a window by title' },
    { name: 'linux_list_windows', description: 'List open windows' },
    { name: 'linux_fullscreen', description: 'Toggle fullscreen' },
    { name: 'linux_volume_set', description: 'Set volume level' },
    { name: 'linux_volume_up', description: 'Increase volume' },
    { name: 'linux_volume_down', description: 'Decrease volume' },
    { name: 'linux_mute_toggle', description: 'Toggle mute' },
    { name: 'linux_brightness_set', description: 'Set brightness' },
    { name: 'linux_brightness_up', description: 'Increase brightness' },
    { name: 'linux_brightness_down', description: 'Decrease brightness' },
    { name: 'linux_screenshot', description: 'Take screenshot' },
    { name: 'linux_screenshot_region', description: 'Take region screenshot' },
    { name: 'linux_clipboard_copy', description: 'Copy text to clipboard' },
    { name: 'linux_clipboard_paste', description: 'Get clipboard content' },
    { name: 'linux_lock_screen', description: 'Lock screen' },
    { name: 'linux_suspend', description: 'Suspend/sleep' },
    { name: 'linux_shutdown', description: 'Shutdown' },
    { name: 'linux_restart', description: 'Restart' },
    { name: 'linux_logout', description: 'Log out' },
    { name: 'linux_get_battery', description: 'Get battery status' },
    { name: 'linux_wifi_status', description: 'WiFi status' },
    { name: 'linux_wifi_connect', description: 'Connect to WiFi' },
    { name: 'linux_wifi_disconnect', description: 'Disconnect WiFi' },
    { name: 'linux_bluetooth_on', description: 'Turn on Bluetooth' },
    { name: 'linux_bluetooth_off', description: 'Turn off Bluetooth' },
    { name: 'linux_bluetooth_connect', description: 'Connect BT device' },
    { name: 'linux_notify', description: 'Send desktop notification' },
  ];

  private context!: PluginContext;
  private desktop!: DesktopBackend;
  private audio!: LinuxAudio;
  private display!: LinuxDisplay;
  private clipboard!: LinuxClipboard;
  private screenshot!: LinuxScreenshot;
  private network!: LinuxNetwork;
  private bluetooth!: LinuxBluetooth;
  private power!: LinuxPower;
  private notifications!: LinuxNotifications;

  async initialize(context: PluginContext): Promise<void> {
    this.context = context;
    this.desktop = await detectDesktopBackend(context.shell);
    this.audio = new LinuxAudio(context.shell);
    this.display = new LinuxDisplay(context.shell);
    this.clipboard = new LinuxClipboard(context.shell);
    this.screenshot = new LinuxScreenshot(context.shell);
    this.network = new LinuxNetwork(context.shell);
    this.bluetooth = new LinuxBluetooth(context.shell);
    this.power = new LinuxPower(context.shell);
    this.notifications = new LinuxNotifications(context.shell);
  }

  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    try {
      switch (action) {
        case 'linux_launch_app': await this.desktop.launchApp(params.app as string); break;
        case 'linux_close_app': await this.desktop.closeApp(params.app as string); break;
        case 'linux_switch_workspace': await this.desktop.switchWorkspace(params.n as number); break;
        case 'linux_move_window': await this.desktop.moveToWorkspace(params.n as number); break;
        case 'linux_focus_window': await this.desktop.focusWindow(params.title as string); break;
        case 'linux_list_windows': return { success: true, data: await this.desktop.listWindows() };
        case 'linux_fullscreen': await this.desktop.toggleFullscreen(); break;
        
        case 'linux_volume_set': await this.audio.setVolume(params.level as number); break;
        case 'linux_volume_up': await this.audio.volumeUp(); break;
        case 'linux_volume_down': await this.audio.volumeDown(); break;
        case 'linux_mute_toggle': await this.audio.toggleMute(); break;
        
        case 'linux_brightness_set': await this.display.setBrightness(params.level as number); break;
        case 'linux_brightness_up': await this.display.brightnessUp(); break;
        case 'linux_brightness_down': await this.display.brightnessDown(); break;
        
        case 'linux_screenshot': return { success: true, data: await this.screenshot.captureFull() };
        case 'linux_screenshot_region': return { success: true, data: await this.screenshot.captureRegion() };
        
        case 'linux_clipboard_copy': await this.clipboard.copy(params.text as string); break;
        case 'linux_clipboard_paste': return { success: true, data: await this.clipboard.paste() };
        
        case 'linux_lock_screen': await this.power.lock(); break;
        case 'linux_suspend': await this.power.suspend(); break;
        case 'linux_shutdown': await this.power.shutdown(); break;
        case 'linux_restart': await this.power.restart(); break;
        case 'linux_logout': await this.power.logout(); break;
        case 'linux_get_battery': {
          const battery = await this.power.getBatteryStatus();
          return { success: true, data: battery };
        }
        
        case 'linux_wifi_status': return { success: true, data: await this.network.status() };
        case 'linux_wifi_connect': await this.network.connectWifi(params.ssid as string, params.password as string); break;
        case 'linux_wifi_disconnect': await this.network.disconnectWifi(); break;
        
        case 'linux_bluetooth_on': await this.bluetooth.turnOn(); break;
        case 'linux_bluetooth_off': await this.bluetooth.turnOff(); break;
        case 'linux_bluetooth_connect': await this.bluetooth.connect(params.mac as string); break;
        
        case 'linux_notify': await this.notifications.send(params.title as string, params.message as string); break;
        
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
