import type { SafeShellExecutor } from '../../utils/shell.js';

export class DockerManager {
  constructor(private shell: SafeShellExecutor) {}

  async ps(): Promise<string> {
    const res = await this.shell.executeBinary('docker', ['ps', '--format', '{{json .}}']);
    return res.stdout;
  }

  async start(container: string): Promise<void> {
    await this.shell.executeBinary('docker', ['start', container]);
  }

  async stop(container: string): Promise<void> {
    await this.shell.executeBinary('docker', ['stop', container]);
  }

  async composeUp(cwd?: string): Promise<void> {
    await this.shell.executeBinary('docker', ['compose', 'up', '-d'], { cwd });
  }

  async composeDown(cwd?: string): Promise<void> {
    await this.shell.executeBinary('docker', ['compose', 'down'], { cwd });
  }
}
