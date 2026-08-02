import type { SafeShellExecutor } from '../../utils/shell.js';

export class LinuxNotifications {
  constructor(private shell: SafeShellExecutor) {}

  async send(title: string, message: string): Promise<void> {
    await this.shell.executeBinary('notify-send', [title, message]);
  }
}
