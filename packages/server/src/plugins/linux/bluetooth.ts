import type { SafeShellExecutor } from '../../utils/shell.js';

export class LinuxBluetooth {
  constructor(private shell: SafeShellExecutor) {}

  async turnOn(): Promise<void> {
    await this.shell.executeBinary('bluetoothctl', ['power', 'on']);
  }

  async turnOff(): Promise<void> {
    await this.shell.executeBinary('bluetoothctl', ['power', 'off']);
  }

  async connect(macAddress: string): Promise<void> {
    await this.shell.executeBinary('bluetoothctl', ['connect', macAddress]);
  }
}
