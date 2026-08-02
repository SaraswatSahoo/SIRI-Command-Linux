import type { SafeShellExecutor } from '../../utils/shell.js';

export class OCRManager {
  constructor(private shell: SafeShellExecutor) {}

  async ocrFile(filePath: string): Promise<string> {
    const res = await this.shell.executeBinary('tesseract', [filePath, 'stdout']);
    return res.stdout;
  }
}
