import { Server } from 'socket.io';
import type { Server as HTTPServer } from 'http';
import { createLogger } from '../utils/logger.js';

const log = createLogger('websocket');

export const setupWebSocket = (server: HTTPServer) => {
  const io = new Server(server, { cors: { origin: '*' } });

  io.on('connection', (socket) => {
    log.info({ id: socket.id }, 'Client connected');
    socket.on('disconnect', () => log.info({ id: socket.id }, 'Client disconnected'));
  });

  return io;
};
