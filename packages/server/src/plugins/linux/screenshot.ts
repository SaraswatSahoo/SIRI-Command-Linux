import type { SafeShellExecutor } from '../../utils/shell.js';
import * as path from 'path';
import * as os from 'os';

export class LinuxScreenshot {
  constructor(private shell: SafeShellExecutor) {}

  private getSavePath(): string {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(os.homedir(), 'Pictures', 'Screenshots', `screenshot-${timestamp}.png`);
  }

  async captureFull(): Promise<string> {
    const savePath = this.getSavePath();
    // Ensure dir exists
    await this.shell.executeBinary('mkdir', ['-p', path.dirname(savePath)]);
    await this.shell.executeBinary('grim', [savePath]);
    return savePath;
  }

  async captureRegion(): Promise<string> {
    const savePath = this.getSavePath();
    await this.shell.executeBinary('mkdir', ['-p', path.dirname(savePath)]);
    // slurp gets the geometry, we run slurp first then pass to grim.
    const slurpRes = await this.shell.executeBinary('slurp', []);
    const geometry = slurpRes.stdout.trim();
    if (geometry) {
      await this.shell.executeBinary('grim', ['-g', geometry, savePath]);
    }
    return savePath;
  }
}
