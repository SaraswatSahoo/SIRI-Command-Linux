import type { SafeShellExecutor } from '../../utils/shell.js';

export class LinuxPower {
  constructor(private shell: SafeShellExecutor) {}

  async lock(): Promise<void> {
    try {
      await this.shell.executeBinary('hyprlock', []);
    } catch {
      try {
        await this.shell.executeBinary('swaylock', []);
      } catch {
        try {
          await this.shell.executeBinary('loginctl', ['lock-session']);
        } catch {
          try {
            await this.shell.executeBinary('gtklock', []);
          } catch {
            await this.shell.executeBinary('xset', ['dpms', 'force', 'off']);
          }
        }
      }
    }
  }

  async suspend(): Promise<void> {
    await this.shell.executeBinary('systemctl', ['suspend']);
  }

  async shutdown(): Promise<void> {
    await this.shell.executeBinary('systemctl', ['poweroff']);
  }

  async restart(): Promise<void> {
    await this.shell.executeBinary('systemctl', ['reboot']);
  }

  async logout(): Promise<void> {
    await this.shell.executeBinary('loginctl', ['terminate-user', '']);
  }

  async getBatteryStatus(): Promise<{ percentage: number; isCharging: boolean }> {
    try {
      const output = String(await this.shell.executeBinary('upower', ['-i', '/org/freedesktop/UPower/devices/battery_BAT0']));
      const percentageMatch = output.match(/percentage:\s+(\d+)/);
      const stateMatch = output.match(/state:\s+(\w+)/);
      
      const percentage = percentageMatch && percentageMatch[1] ? parseInt(percentageMatch[1], 10) : 100;
      const isCharging = stateMatch && stateMatch[1] ? stateMatch[1] === 'charging' || stateMatch[1] === 'fully-charged' : false;
      
      return { percentage, isCharging };
    } catch {
      // Fallback if upower fails or BAT0 doesn't exist (e.g. BAT1)
      try {
        const capacity = String(await this.shell.executeBinary('cat', ['/sys/class/power_supply/BAT0/capacity']));
        const status = String(await this.shell.executeBinary('cat', ['/sys/class/power_supply/BAT0/status']));
        return {
          percentage: parseInt(capacity.trim(), 10) || 100,
          isCharging: status.trim().toLowerCase() === 'charging'
        };
      } catch {
        return { percentage: 100, isCharging: false };
      }
    }
  }
}
