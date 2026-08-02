// ============================================
// WebSocket Event Types
// ============================================

export interface WSEvents {
  // Server → Client
  'command:started': { id: string; command: string };
  'command:progress': { id: string; message: string; percent?: number };
  'command:completed': { id: string; result: import('./command.js').CommandResponse };
  'command:error': { id: string; error: string };
  'metrics:update': import('./system.js').SystemMetrics;
  'device:status': { deviceId: string; status: string };
  'plugin:status': { pluginId: string; healthy: boolean };
  'notification': { title: string; message: string; type: 'info' | 'success' | 'warning' | 'error' };
  'log:entry': { level: string; message: string; timestamp: string; module?: string };

  // Client → Server
  'command:send': { command: string; targetOS?: string };
  'command:cancel': { id: string };
  'metrics:subscribe': { interval?: number };
  'metrics:unsubscribe': {};
}
