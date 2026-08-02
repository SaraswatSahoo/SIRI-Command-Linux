import { DesktopBackend } from './base.js';
import type { SafeShellExecutor } from '../../../utils/shell.js';

export class HyprlandBackend extends DesktopBackend {
  constructor(private shell: SafeShellExecutor) {
    super();
  }

  async launchApp(app: string): Promise<void> {
    await this.shell.executeBinary('hyprctl', ['dispatch', 'exec', app]);
  }

  async closeApp(app: string): Promise<void> {
    // Usually close active or by title, here we just killactive as a simple approximation if app not provided, or fallback to pkill
    if (app) {
      await this.shell.executeBinary('pkill', [app]);
    } else {
      await this.shell.executeBinary('hyprctl', ['dispatch', 'killactive']);
    }
  }

  async listWindows(): Promise<any[]> {
    const result = await this.shell.executeBinary('hyprctl', ['clients', '-j']);
    if (!result.stdout) return [];
    return JSON.parse(result.stdout);
  }

  async focusWindow(title: string): Promise<void> {
    await this.shell.executeBinary('hyprctl', ['dispatch', 'focuswindow', `title:${title}`]);
  }

  async switchWorkspace(n: number): Promise<void> {
    await this.shell.executeBinary('hyprctl', ['dispatch', 'workspace', n.toString()]);
  }

  async moveToWorkspace(n: number): Promise<void> {
    await this.shell.executeBinary('hyprctl', ['dispatch', 'movetoworkspacesilent', n.toString()]);
  }

  async toggleFullscreen(): Promise<void> {
    await this.shell.executeBinary('hyprctl', ['dispatch', 'fullscreen']);
  }
}
