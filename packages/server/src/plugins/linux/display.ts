import type { SafeShellExecutor } from '../../utils/shell.js';

export class LinuxDisplay {
  constructor(private shell: SafeShellExecutor) {}

  async setBrightness(level: number): Promise<void> {
    const validLevel = Math.max(0, Math.min(100, level));
    await this.shell.executeBinary('brightnessctl', ['set', `${validLevel}%`]);
  }

  async brightnessUp(): Promise<void> {
    await this.shell.executeBinary('brightnessctl', ['set', '5%+']);
  }

  async brightnessDown(): Promise<void> {
    await this.shell.executeBinary('brightnessctl', ['set', '5%-']);
  }
}
