import type {
  AuditEntry,
  CommandResponse,
  HealthResponse,
  HistoryEntry,
  Memory,
  PendingConfirmationInfo,
  Reminder,
  Routine,
  RoutineStep,
  SystemMetrics,
  ToolInfo,
} from '@siri-command/shared';

const KEY_STORAGE = 'jarvis.apiKey';

/**
 * The key is typed in once and kept in this browser only. It is deliberately never
 * baked into the build: the bundle is served without authentication.
 */
export function getApiKey(): string {
  return localStorage.getItem(KEY_STORAGE) ?? '';
}

export function setApiKey(key: string): void {
  if (key) localStorage.setItem(KEY_STORAGE, key.trim());
  else localStorage.removeItem(KEY_STORAGE);
  window.dispatchEvent(new Event('jarvis:key-changed'));
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${getApiKey()}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "Can't reach JARVIS. Is the server running?");
  }
  if (res.status === 401) {
    window.dispatchEvent(new Event('jarvis:unauthorized'));
    throw new ApiError(401, 'Access key rejected.');
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`);
  return body as T;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export interface Settings {
  assistantName: string;
  userName?: string;
  model: string;
  effort: string;
  webSearch: boolean;
  fallbacks: boolean;
  quickCommands: string;
  llmConfigured: boolean;
  sessionIdleMinutes: number;
  confirmTimeoutSeconds: number;
  homeAssistant: boolean;
  phonePush: boolean;
  port: number;
  version: string;
}

export interface Job {
  id: string;
  title: string;
  status: 'running' | 'succeeded' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  output: string;
}

export const api = {
  health: () => fetch('/api/health').then((r) => r.json() as Promise<HealthResponse>),
  command: (command: string, opts: { sessionId?: string; confirm?: boolean } = {}) =>
    request<CommandResponse>('/command', json('POST', { command, source: 'dashboard', sessionId: opts.sessionId ?? 'dashboard', confirm: opts.confirm })),
  resetSession: (id = 'dashboard') => request<{ ok: true }>(`/sessions/${encodeURIComponent(id)}/reset`, json('POST')),
  pending: (id = 'dashboard') => request<{ pending: PendingConfirmationInfo | null }>(`/sessions/${encodeURIComponent(id)}/pending`),
  history: (limit = 100) => request<HistoryEntry[]>(`/history?limit=${limit}`),
  replay: (id: string) => request<CommandResponse>(`/history/${encodeURIComponent(id)}/replay`, json('POST')),
  audit: (limit = 200) => request<AuditEntry[]>(`/audit?limit=${limit}`),
  tools: () => request<ToolInfo[]>('/tools'),
  jobs: () => request<Job[]>('/jobs'),
  routines: () => request<Routine[]>('/routines'),
  saveRoutine: (r: { name: string; description: string; triggers: string[]; steps: RoutineStep[] }) => request<Routine>('/routines', json('POST', r)),
  runRoutine: (id: string) => request<CommandResponse>(`/routines/${encodeURIComponent(id)}/run`, json('POST')),
  deleteRoutine: (id: string) => request<{ ok: true }>(`/routines/${encodeURIComponent(id)}`, json('DELETE')),
  memories: (q = '') => request<Memory[]>(`/memories${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  addMemory: (content: string, category: string) => request<Memory>('/memories', json('POST', { content, category })),
  updateMemory: (id: number, content: string) => request<Memory>(`/memories/${id}`, json('PUT', { content })),
  deleteMemory: (id: number) => request<{ ok: true }>(`/memories/${id}`, json('DELETE')),
  reminders: () => request<{ upcoming: Reminder[]; recent: Reminder[] }>('/reminders'),
  cancelReminder: (id: number) => request<{ ok: true }>(`/reminders/${id}/cancel`, json('POST')),
  metrics: () => request<SystemMetrics>('/system/metrics'),
  settings: () => request<Settings>('/settings'),
};
