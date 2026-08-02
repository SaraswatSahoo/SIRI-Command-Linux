import { PowerShellExecutor } from './powershell.js';

export class WindowsMedia {
  constructor(private ps: PowerShellExecutor) {}

  async setVolume(level: number): Promise<void> {
    // Requires a small script, simulating with Audio endpoint volume
    const script = `
      $obj = new-object -com wscript.shell
      # simplified volume control via sendkeys is not precise, just simulating
      # actual implementation would use AudioEndpoint API via C# inline
    `;
    await this.ps.runScript(script);
  }

  async playPause(): Promise<void> {
    await this.ps.runScript(`
      $obj = new-object -com wscript.shell
      $obj.SendKeys([char]179)
    `);
  }
}
