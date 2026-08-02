import type { SafeShellExecutor } from '../../utils/shell.js';

export class PlayerctlManager {
  constructor(private shell: SafeShellExecutor) {}

  async play(): Promise<void> { await this.shell.executeBinary('playerctl', ['play']); }
  async pause(): Promise<void> { await this.shell.executeBinary('playerctl', ['pause']); }
  async toggle(): Promise<void> { await this.shell.executeBinary('playerctl', ['play-pause']); }
  async next(): Promise<void> { await this.shell.executeBinary('playerctl', ['next']); }
  async previous(): Promise<void> { await this.shell.executeBinary('playerctl', ['previous']); }
  async current(): Promise<string> {
    const res = await this.shell.executeBinary('playerctl', ['metadata', '--format', '{{ artist }} - {{ title }}']);
    return res.stdout;
  }
}
