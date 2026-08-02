import { PowerShellExecutor } from './powershell.js';

export class WindowsDisplay {
  constructor(private ps: PowerShellExecutor) {}

  async setBrightness(level: number): Promise<void> {
    const validLevel = Math.max(0, Math.min(100, level));
    const script = `(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, ${validLevel})`;
    await this.ps.runScript(script);
  }
}
