import type { SafeShellExecutor } from '../../utils/shell.js';

export class KubernetesManager {
  constructor(private shell: SafeShellExecutor) {}
  async getPods(namespace?: string): Promise<string> {
    const args = ['get', 'pods'];
    if (namespace) args.push('-n', namespace);
    const res = await this.shell.executeBinary('kubectl', args);
    return res.stdout;
  }
}

export class TerminalManager {
  constructor(private shell: SafeShellExecutor) {}
  async openTerminal(dir: string): Promise<void> {
    await this.shell.executeBinary('gnome-terminal', ['--working-directory', dir]);
  }
}

export class TmuxManager {
  constructor(private shell: SafeShellExecutor) {}
  async newSession(name: string, dir?: string): Promise<void> {
    const args = ['new-session', '-d', '-s', name];
    if (dir) args.push('-c', dir);
    await this.shell.executeBinary('tmux', args);
  }
}

export class ProjectScaffolder {
  constructor(private shell: SafeShellExecutor) {}
  async scaffold(type: string, name: string): Promise<void> {
    if (type === 'react') {
      await this.shell.executeBinary('npx', ['create-react-app', name]);
    } else if (type === 'vite') {
      await this.shell.executeBinary('npm', ['create', 'vite@latest', name, '--', '--template', 'react-ts']);
    } else {
      throw new Error('Unsupported template type');
    }
  }
}
