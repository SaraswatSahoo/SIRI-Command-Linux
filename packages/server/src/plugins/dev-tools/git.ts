import type { SafeShellExecutor } from '../../utils/shell.js';

export class GitManager {
  constructor(private shell: SafeShellExecutor) {}

  async clone(url: string, dir?: string): Promise<string> {
    const args = ['clone', url];
    if (dir) args.push(dir);
    const res = await this.shell.executeBinary('git', args);
    return res.stdout;
  }

  async status(cwd?: string): Promise<string> {
    const res = await this.shell.executeBinary('git', ['status', '-s'], { cwd });
    return res.stdout;
  }

  async commit(message: string, cwd?: string): Promise<string> {
    const res = await this.shell.executeBinary('git', ['commit', '-m', message], { cwd });
    return res.stdout;
  }

  async push(cwd?: string): Promise<string> {
    const res = await this.shell.executeBinary('git', ['push'], { cwd });
    return res.stdout;
  }
}
