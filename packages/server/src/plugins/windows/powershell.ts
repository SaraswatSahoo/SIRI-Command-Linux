import type { SafeShellExecutor } from '../../utils/shell.js';

export class PowerShellExecutor {
  constructor(private shell: SafeShellExecutor) {}

  async runScript(script: string): Promise<string> {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const res = await this.shell.executeBinary('powershell.exe', ['-EncodedCommand', encoded]);
    return res.stdout;
  }
}
