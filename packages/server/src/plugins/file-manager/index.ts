import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { OCRManager } from './ocr.js';

export class FileManagerPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'file-manager-plugin',
    name: 'File Manager & Tools',
    version: '1.0.0',
    description: 'File transfer, clipboard sync, and OCR',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'file_ocr', description: 'OCR an image file' },
    { name: 'file_transfer', description: 'Transfer a file' }
  ];

  private ocr!: OCRManager;

  async initialize(context: PluginContext): Promise<void> {
    this.ocr = new OCRManager(context.shell);
  }

  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    try {
      switch (action) {
        case 'file_ocr': return { success: true, data: await this.ocr.ocrFile(params.filePath as string) };
        case 'file_transfer': return { success: true, data: 'Not fully implemented' };
        default: return { success: false, error: 'Unknown action' };
      }
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async healthCheck(): Promise<PluginHealthStatus> {
    return { status: 'healthy' };
  }

  async shutdown(): Promise<void> {}
}
