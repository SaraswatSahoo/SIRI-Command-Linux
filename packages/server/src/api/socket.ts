import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { ServerToClientEvents } from '@siri-command/shared';
import type { Services } from '../container.js';
import { keyMatches } from './auth.js';
import { createLogger } from '../logger.js';

const log = createLogger('socket');

export function attachSocket(http: HttpServer, services: Services, allowedOrigins: string[]): Server<Record<string, never>, ServerToClientEvents> {
  const io = new Server<Record<string, never>, ServerToClientEvents>(http, {
    cors: { origin: allowedOrigins, credentials: false },
    maxHttpBufferSize: 64 * 1024,
  });

  io.use((socket, next) => {
    const auth = socket.handshake.auth as { token?: unknown } | undefined;
    if (keyMatches(auth?.token, services.config.SIRI_API_KEY)) return next();
    log.warn({ ip: socket.handshake.address }, 'Rejected WebSocket connection with a bad key');
    next(new Error('unauthorized'));
  });

  io.on('connection', (socket) => {
    log.debug({ id: socket.id }, 'Client connected');
    services.metrics.setWatching(true);
    socket.on('disconnect', () => {
      services.metrics.setWatching(io.engine.clientsCount > 0);
    });
  });

  const { events } = services;
  events.on('command:started', (d) => io.emit('command:started', d));
  events.on('command:action', (d) => io.emit('command:action', d));
  events.on('command:tool', (d) => io.emit('command:tool', d));
  events.on('command:completed', (d) => io.emit('command:completed', d));
  events.on('assistant:announce', (d) => io.emit('assistant:announce', d));
  events.on('metrics:update', (d) => io.emit('metrics:update', d));
  return io;
}
