import type { SafeShellExecutor } from '../../utils/shell.js';
import * as playwright from 'playwright';

export class BrowserManager {
  private browser: playwright.Browser | null = null;
  private port = 9222;
  private profileDir = process.env.CHROME_PROFILE || 'Profile 5';

  constructor(private shell: SafeShellExecutor) {}

  async connect(): Promise<playwright.Browser> {
    if (this.browser?.isConnected()) {
      return this.browser;
    }

    // 1. Try connecting to existing CDP debugging port
    try {
      this.browser = await playwright.chromium.connectOverCDP(`http://localhost:${this.port}`);
      return this.browser;
    } catch (e) {
      // 2. Check if a browser process is ALREADY open on the system
      const isRunning = await this.isBrowserProcessRunning();
      if (!isRunning) {
        // Only launch new Chrome process with CDP if NO browser is currently running
        await this.launchBrowserWithDebugPort();
        await new Promise((r) => setTimeout(r, 1500));
        this.browser = await playwright.chromium.connectOverCDP(`http://localhost:${this.port}`);
        return this.browser;
      }

      // If browser is already running without debug port, fail fast to trigger direct OS tab open
      throw new Error('Browser is running without active CDP debug port');
    }
  }

  private async isBrowserProcessRunning(): Promise<boolean> {
    const processNames = ['google-chrome', 'chrome', 'brave', 'chromium'];
    for (const name of processNames) {
      try {
        const res = await this.shell.executeBinary('pgrep', ['-f', name]);
        if (res.stdout.trim().length > 0) return true;
      } catch {
        // Not running under this name
      }
    }
    return false;
  }

  public async findBrowserBinary(): Promise<string> {
    const candidates = [
      'google-chrome-stable',
      'google-chrome',
      'brave-browser',
      'brave',
      'chromium-browser',
      'chromium',
      'zen-browser',
      'firefox',
    ];

    for (const bin of candidates) {
      try {
        const res = await this.shell.executeBinary('which', [bin]);
        const found = res.stdout.trim();
        if (found) return found;
      } catch {
        // Try next
      }
    }

    return 'xdg-open';
  }

  public async launchBrowserWithDebugPort(): Promise<string> {
    const executable = await this.findBrowserBinary();
    if (executable !== 'xdg-open') {
      try {
        await this.shell.executeBinary(executable, [
          `--profile-directory=${this.profileDir}`,
          `--remote-debugging-port=${this.port}`,
        ]);
      } catch {
        // Launched in background
      }
    }
    return executable;
  }

  /**
   * Opens URL in the active Chrome profile window without displaying the Profile Picker.
   */
  async openUrlFallback(url: string): Promise<void> {
    const bin = await this.findBrowserBinary();
    if (bin !== 'xdg-open') {
      try {
        await this.shell.executeBinary(bin, [
          `--profile-directory=${this.profileDir}`,
          url,
        ]);
        return;
      } catch {
        // Fallback to xdg-open if binary invocation fails
      }
    }

    try {
      await this.shell.executeBinary('xdg-open', [url]);
    } catch {
      await this.shell.executeBinary(bin, [url]);
    }
  }

  async disconnect(): Promise<void> {
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        // Ignore disconnect errors
      }
      this.browser = null;
    }
  }
}
