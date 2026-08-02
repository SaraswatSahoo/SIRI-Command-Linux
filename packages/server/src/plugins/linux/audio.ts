import type { SafeShellExecutor } from '../../utils/shell.js';

export class LinuxAudio {
  constructor(private shell: SafeShellExecutor) {}

  async setVolume(level: number): Promise<void> {
    const validLevel = Math.max(0, Math.min(100, level));
    await this.shell.executeBinary('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', `${validLevel}%`]);
  }

  async volumeUp(): Promise<void> {
    await this.shell.executeBinary('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', '5%+']);
  }

  async volumeDown(): Promise<void> {
    await this.shell.executeBinary('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', '5%-']);
  }

  async toggleMute(): Promise<void> {
    await this.shell.executeBinary('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle']);
  }
}
