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

  async getBatteryStatus(): Promise<{ percentage: number; isCharging: boolean }> {
    const script = `
      $battery = Get-WmiObject -Class Win32_Battery
      $status = @{
        percentage = $battery.EstimatedChargeRemaining
        isCharging = $battery.BatteryStatus -eq 2
      }
      $status | ConvertTo-Json
    `;
    const result = await this.ps.runScript(script);
    try {
      const parsed = JSON.parse(result);
      return {
        percentage: Number(parsed.percentage) || 100,
        isCharging: Boolean(parsed.isCharging)
      };
    } catch {
      return { percentage: 100, isCharging: false };
    }
  }

  async setBrightness(level: number): Promise<void> {
    const validLevel = Math.max(0, Math.min(100, level));
    const script = `
      $brightness = ${validLevel}
      $monitor = Get-WmiObject -Namespace root\\wmi -Class WmiMonitorBrightnessMethods
      $monitor.WmiSetBrightness(1, $brightness)
    `;
    await this.ps.runScript(script);
  }

  async minimizeAllWindows(): Promise<void> {
    const script = `
      $shell = New-Object -ComObject Shell.Application
      $shell.MinimizeAll()
    `;
    await this.ps.runScript(script);
  }
}
