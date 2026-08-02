import type { SafeShellExecutor } from '../../utils/shell.js';

export class PacmanManager {
  constructor(private shell: SafeShellExecutor) {}

  async install(pkg: string): Promise<void> {
    await this.shell.executeBinary('sudo', ['pacman', '-S', '--noconfirm', pkg]);
  }

  async remove(pkg: string): Promise<void> {
    await this.shell.executeBinary('sudo', ['pacman', '-Rs', '--noconfirm', pkg]);
  }
}

export class AurManager {
  constructor(private shell: SafeShellExecutor) {}
  
  async install(pkg: string): Promise<void> {
    // default yay
    await this.shell.executeBinary('yay', ['-S', '--noconfirm', pkg]);
  }
}

export class PackageResolver {
  constructor(private shell: SafeShellExecutor) {}
  
  async resolveAndInstall(pkg: string): Promise<void> {
    // simplified resolver, tries pacman then aur
    try {
      await this.shell.executeBinary('sudo', ['pacman', '-S', '--noconfirm', pkg]);
    } catch {
      await this.shell.executeBinary('yay', ['-S', '--noconfirm', pkg]);
    }
  }
}
