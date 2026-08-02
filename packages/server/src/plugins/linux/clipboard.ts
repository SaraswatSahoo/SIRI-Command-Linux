import type { SafeShellExecutor } from '../../utils/shell.js';

export class LinuxClipboard {
  constructor(private shell: SafeShellExecutor) {}

  async copy(text: string): Promise<void> {
    try {
      await this.shell.executeBinary('wl-copy', [text]);
    } catch {
      await this.shell.executeBinary('xclip', ['-selection', 'clipboard'], { input: text } as any);
    }
  }

  async paste(): Promise<string> {
    try {
      const res = await this.shell.executeBinary('wl-paste', []);
      return res.stdout;
    } catch {
      const res = await this.shell.executeBinary('xclip', ['-selection', 'clipboard', '-o']);
      return res.stdout;
    }
  }
}
