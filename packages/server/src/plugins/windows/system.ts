import { PowerShellExecutor } from './powershell.js';

export class WindowsSystem {
  constructor(private ps: PowerShellExecutor) {}

  async lock(): Promise<void> {
    await this.ps.runScript('rundll32.exe user32.dll,LockWorkStation');
  }

  async shutdown(): Promise<void> {
    await this.ps.runScript('Stop-Computer -Force');
  }

  async restart(): Promise<void> {
    await this.ps.runScript('Restart-Computer -Force');
  }

  async sleep(): Promise<void> {
    await this.ps.runScript('rundll32.exe powrprof.dll,SetSuspendState 0,1,0');
  }
}
