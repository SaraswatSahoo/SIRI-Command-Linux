import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { ServerToClientEvents } from '@siri-command/shared';
import { getApiKey } from './api';

type Client = Socket<ServerToClientEvents, Record<string, never>>;
let socket: Client | null = null;
let socketKey = '';

/** One shared, authenticated socket; recreated when the access key changes. */
function getSocket(): Client {
  const key = getApiKey();
  if (!socket || socketKey !== key) {
    socket?.close();
    socketKey = key;
    socket = io({ auth: { token: key }, transports: ['websocket', 'polling'], reconnectionDelayMax: 10_000 });
  }
  return socket;
}

export function useConnected(): boolean {
  const [connected, setConnected] = useState(() => getSocket().connected);
  useEffect(() => {
    const s = getSocket();
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    s.on('connect', on);
    s.on('disconnect', off);
    s.on('connect_error', off);
    setConnected(s.connected);
    return () => {
      s.off('connect', on);
      s.off('disconnect', off);
      s.off('connect_error', off);
    };
  }, []);
  return connected;
}

/** Subscribes to a server event for the lifetime of the component. */
export function useLive<E extends keyof ServerToClientEvents>(event: E, handler: ServerToClientEvents[E]): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = getSocket();
    const fn = ((...args: unknown[]) => (ref.current as (...a: unknown[]) => void)(...args)) as never;
    s.on(event, fn);
    return () => {
      s.off(event, fn);
    };
  }, [event]);
}

export function resetSocket(): void {
  socket?.close();
  socket = null;
}
