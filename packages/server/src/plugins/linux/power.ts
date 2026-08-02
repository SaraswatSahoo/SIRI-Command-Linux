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
}
