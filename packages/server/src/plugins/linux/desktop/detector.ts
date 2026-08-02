import type { SafeShellExecutor } from '../../../utils/shell.js';
import { DesktopBackend } from './base.js';
import { HyprlandBackend } from './hyprland.js';

export async function detectDesktopBackend(shell: SafeShellExecutor): Promise<DesktopBackend> {
  const envResult = await shell.executeBinary('env', []);
  const envVars = envResult.stdout.split('\n').reduce((acc, line) => {
    const [key, value] = line.split('=');
    if (key && value !== undefined) acc[key] = value;
    return acc;
  }, {} as Record<string, string>);

  if (envVars['HYPRLAND_INSTANCE_SIGNATURE']) {
    return new HyprlandBackend(shell);
  }

  // Fallback to hyprland for now as it's the primary focus
  return new HyprlandBackend(shell);
}
