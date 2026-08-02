import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PlatformInfo } from '../../../src/utils/platform.js';

// Mock child_process
vi.mock('child_process', () => ({
  execFile: vi.fn((file: string, args: string[], _opts: unknown, callback: Function) => {
    if (file === 'which' && args[0] === 'google-chrome-stable') {
      callback(null, { stdout: '/usr/bin/google-chrome-stable', stderr: '' });
    } else if (file === 'which') {
      callback(new Error('not found'), { stdout: '', stderr: '' });
    } else if (file === 'tailscale') {
      callback(new Error('not found'), { stdout: '', stderr: '' });
    } else {
      callback(null, { stdout: '', stderr: '' });
    }
  }),
}));

describe('PlatformInfo', () => {
  let platform: PlatformInfo;

  beforeEach(() => {
    platform = new PlatformInfo();
    vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', 'test-signature');
    vi.stubEnv('WAYLAND_DISPLAY', 'wayland-1');
    vi.stubEnv('XDG_SESSION_TYPE', 'wayland');
  });

  it('should detect Linux platform', async () => {
    const info = await platform.getInfo();
    expect(info.os).toBe('linux');
  });

  it('should detect Hyprland from env variable', async () => {
    const info = await platform.getInfo();
    expect(info.desktopEnvironment).toBe('hyprland');
  });

  it('should detect Wayland display server', async () => {
    const info = await platform.getInfo();
    expect(info.isWayland).toBe(true);
    expect(info.displayServer).toBe('wayland');
  });

  it('should cache results', async () => {
    const info1 = await platform.getInfo();
    const info2 = await platform.getInfo();
    expect(info1).toBe(info2); // Same reference = cached
  });

  it('should refresh on demand', async () => {
    const info1 = await platform.getInfo();
    const info2 = await platform.refresh();
    expect(info1).not.toBe(info2); // Different reference = re-detected
  });
});
