import { execFile, ExecFileOptions } from 'child_process';
import { promisify } from 'util';
import { createLogger } from './logger.js';
import { AppError } from '../core/errors/index.js';

const execFileAsync = promisify(execFile);
const log = createLogger('shell');

export class SafeShellExecutor {
  async executeBinary(file: string, args: string[], options: ExecFileOptions = {}) {
    try {
      log.debug({ file, args }, 'Executing binary');
      const { stdout, stderr } = await execFileAsync(file, args, {
        timeout: 10000,
        ...options,
      });
      return { stdout: String(stdout).trim(), stderr: String(stderr).trim(), exitCode: 0 };
    } catch (error: any) {
      log.error({ error, file }, 'Binary execution failed');
      throw new AppError(`Failed to execute ${file}: ${error.message}`);
    }
  }

  async executeScript(script: string, options: ExecFileOptions = {}) {
    const isWindows = process.platform === 'win32';
    const shell = isWindows ? 'powershell.exe' : '/bin/bash';
    const args = isWindows ? ['-Command', script] : ['-c', script];
    
    return this.executeBinary(shell, args, options);
  }
}
