// ============================================
// Device Types
// ============================================

export type DeviceOS = 'windows' | 'linux' | 'darwin';
export type DeviceStatus = 'online' | 'offline' | 'sleeping' | 'unknown';
export type DesktopEnvironment =
  | 'hyprland'
  | 'gnome'
  | 'kde'
  | 'sway'
  | 'i3'
  | 'xfce'
  | 'cinnamon'
  | 'x11-generic'
  | 'wayland-generic'
  | 'windows-desktop'
  | 'unknown';

export interface DeviceInfo {
  id: string;
  name: string;
  hostname: string;
  os: DeviceOS;
  osVersion: string;
  desktopEnvironment: DesktopEnvironment;
  architecture: string;
  isLocal: boolean;
  ipAddress: string;
  tailscaleIp?: string;
  status: DeviceStatus;
  lastSeen: string;
  capabilities: string[];
}
