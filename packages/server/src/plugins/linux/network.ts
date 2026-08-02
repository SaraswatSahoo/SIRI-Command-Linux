import type { SafeShellExecutor } from '../../utils/shell.js';

export class LinuxNetwork {
  constructor(private shell: SafeShellExecutor) {}

  async status(): Promise<string> {
    const res = await this.shell.executeBinary('nmcli', ['general', 'status']);
    return res.stdout;
  }

  async connectWifi(ssid: string, password?: string): Promise<void> {
    const args = ['device', 'wifi', 'connect', ssid];
    if (password) {
      args.push('password', password);
    }
    await this.shell.executeBinary('nmcli', args);
  }

  async disconnectWifi(): Promise<void> {
    // get active connection
    const res = await this.shell.executeBinary('nmcli', ['-t', '-f', 'DEVICE,TYPE,STATE', 'dev']);
    const lines = res.stdout.split('\n');
    for (const line of lines) {
      const [dev, type, state] = line.split(':');
      if (type === 'wifi' && state === 'connected') {
        if (dev) await this.shell.executeBinary('nmcli', ['device', 'disconnect', dev]);
      }
    }
  }
}
