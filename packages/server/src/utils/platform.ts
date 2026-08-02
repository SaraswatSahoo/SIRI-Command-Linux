import { execFile } from 'child_process';
import { promisify } from 'util';
import { createLogger } from './logger.js';
import type { DesktopEnvironment } from '@siri-command/shared';

const execFileAsync = promisify(execFile);
const log = createLogger('platform');

/**
 * Detects the current platform, desktop environment, display server,
 * default browser, terminal, and other system characteristics.
 */
export class PlatformInfo {
  private _cache: PlatformDetails | null = null;

  /** Get cached platform info (detects on first call). */
  async getInfo(): Promise<PlatformDetails> {
    if (this._cache) return this._cache;
    this._cache = await this.detect();
    return this._cache;
  }

  /** Force re-detection. */
  async refresh(): Promise<PlatformDetails> {
    this._cache = null;
    return this.getInfo();
  }

  private async detect(): Promise<PlatformDetails> {
    const os = process.platform === 'win32' ? 'windows' as const : 'linux' as const;
    const architecture = process.arch;
    const hostname = process.env['HOSTNAME'] ?? process.env['COMPUTERNAME'] ?? 'localhost';

    if (os === 'windows') {
      return {
        os,
        desktopEnvironment: 'windows-desktop' as DesktopEnvironment,
        displayServer: 'windows',
        terminal: 'powershell',
        browser: await this.detectBrowserWindows(),
        architecture,
        hostname,
        isTailscale: await this.checkTailscale(),
        isWayland: false,
      };
    }

    const desktopEnvironment = this.detectDesktopEnvironment();
    const displayServer = this.detectDisplayServer();
    const isWayland = displayServer === 'wayland';

    return {
      os,
      desktopEnvironment,
      displayServer,
      terminal: await this.detectTerminal(),
      browser: await this.detectBrowserLinux(),
      architecture,
      hostname,
      isTailscale: await this.checkTailscale(),
      isWayland,
    };
  }

  /** Detect the desktop environment from environment variables. */
  private detectDesktopEnvironment(): DesktopEnvironment {
    // Check Hyprland first (most specific)
    if (process.env['HYPRLAND_INSTANCE_SIGNATURE']) return 'hyprland';

    // Check Sway
    if (process.env['SWAYSOCK']) return 'sway';

    // Check i3
    if (process.env['I3SOCK']) return 'i3';

    // Check XDG_CURRENT_DESKTOP
    const xdgDesktop = (process.env['XDG_CURRENT_DESKTOP'] ?? '').toLowerCase();
    if (xdgDesktop.includes('hyprland')) return 'hyprland';
    if (xdgDesktop.includes('gnome')) return 'gnome';
    if (xdgDesktop.includes('kde') || xdgDesktop.includes('plasma')) return 'kde';
    if (xdgDesktop.includes('sway')) return 'sway';
    if (xdgDesktop.includes('i3')) return 'i3';
    if (xdgDesktop.includes('xfce')) return 'xfce';
    if (xdgDesktop.includes('cinnamon')) return 'cinnamon';

    // Check XDG_SESSION_DESKTOP
    const sessionDesktop = (process.env['XDG_SESSION_DESKTOP'] ?? '').toLowerCase();
    if (sessionDesktop.includes('hyprland')) return 'hyprland';
    if (sessionDesktop.includes('gnome')) return 'gnome';
    if (sessionDesktop.includes('plasma')) return 'kde';

    return 'unknown';
  }

  /** Detect display server (Wayland or X11). */
  private detectDisplayServer(): string {
    if (process.env['WAYLAND_DISPLAY']) return 'wayland';
    if (process.env['DISPLAY']) return 'x11';
    if (process.env['XDG_SESSION_TYPE'] === 'wayland') return 'wayland';
    if (process.env['XDG_SESSION_TYPE'] === 'x11') return 'x11';
    return 'unknown';
  }

  /** Detect installed browser on Linux (Chrome preferred, Brave fallback). */
  private async detectBrowserLinux(): Promise<string> {
    const browsers = [
      'google-chrome-stable',
      'google-chrome',
      'brave-browser',
      'brave',
    ];

    for (const browser of browsers) {
      try {
        await execFileAsync('which', [browser]);
        log.info({ browser }, 'Browser detected');
        return browser;
      } catch {
        // Not found, try next
      }
    }

    log.warn('No supported browser found (Chrome or Brave)');
    return 'google-chrome-stable';
  }

  /** Detect browser on Windows. */
  private async detectBrowserWindows(): Promise<string> {
    // Check common Chrome paths
    const chromePaths = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ];
    const bravePaths = [
      'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    ];

    for (const path of chromePaths) {
      try {
        await execFileAsync('powershell.exe', ['-Command', `Test-Path '${path}'`]);
        return path;
      } catch {
        // Not found
      }
    }

    for (const path of bravePaths) {
      try {
        await execFileAsync('powershell.exe', ['-Command', `Test-Path '${path}'`]);
        return path;
      } catch {
        // Not found
      }
    }

    return 'chrome';
  }

  /** Detect the user's default terminal emulator. */
  private async detectTerminal(): Promise<string> {
    const terminals = ['kitty', 'alacritty', 'foot', 'wezterm', 'gnome-terminal', 'konsole'];

    for (const term of terminals) {
      try {
        await execFileAsync('which', [term]);
        return term;
      } catch {
        // Not found
      }
    }

    return process.env['TERM'] ?? 'xterm';
  }

  /** Check if Tailscale is active. */
  private async checkTailscale(): Promise<boolean> {
    try {
      const { stdout } = await execFileAsync('tailscale', ['status', '--json'], {
        timeout: 3000,
      });
      return stdout.includes('"BackendState":"Running"');
    } catch {
      return false;
    }
  }
}

export interface PlatformDetails {
  os: 'windows' | 'linux';
  desktopEnvironment: DesktopEnvironment;
  displayServer: string;
  terminal: string;
  browser: string;
  architecture: string;
  hostname: string;
  isTailscale: boolean;
  isWayland: boolean;
}
