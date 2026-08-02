import { PowerShellExecutor } from './powershell.js';

export class WindowsApps {
  constructor(private ps: PowerShellExecutor) {}

  async launchApp(app: string): Promise<void> {
    await this.ps.runScript(`Start-Process "${app}"`);
  }

  async closeApp(app: string): Promise<void> {
    await this.ps.runScript(`Stop-Process -Name "${app}" -Force -ErrorAction SilentlyContinue`);
  }
}
