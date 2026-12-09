import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { ActionRecord, Announcement, CommandResponse, CommandSource, SystemMetrics } from '@siri-command/shared';

export interface BusEvents {
  'command:started': [{ id: string; sessionId: string; command: string; source: CommandSource }];
  'command:action': [{ id: string; action: ActionRecord }];
  'command:tool': [{ id: string; tool: string }];
  'command:completed': [CommandResponse];
  'assistant:announce': [Announcement];
  'metrics:update': [SystemMetrics];
}

/** In-process event bus; the WebSocket layer forwards these to clients. */
export class EventBus extends EventEmitter<BusEvents> {
  announce(text: string, kind: Announcement['kind'] = 'info'): Announcement {
    const a: Announcement = { id: randomUUID(), text, kind, timestamp: new Date().toISOString() };
    this.emit('assistant:announce', a);
    return a;
  }
}
