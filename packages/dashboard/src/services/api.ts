const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000';
const API_KEY = import.meta.env.VITE_API_KEY || 'your-secure-api-key-here';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': API_KEY,
    ...options.headers,
  };

  try {
    const response = await fetch(url, { ...options, headers });

    if (!response.ok) {
      let errorMessage = response.statusText;
      try {
        const errorBody = await response.json();
        errorMessage = errorBody.error || errorBody.message || errorMessage;
      } catch (e) {
        // Ignore JSON parse error
      }
      throw new ApiError(response.status, errorMessage);
    }

    return response.json();
  } catch (e: any) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(500, e.message || 'Network request failed');
  }
}

export const api = {
  sendCommand: (command: string) => fetchApi<any>('/api/command', { method: 'POST', body: JSON.stringify({ command }) }),
  getHealth: () => fetchApi<any>('/api/health'),
  getDevices: () => fetchApi<any[]>('/api/devices'),
  getHistory: () => fetchApi<any[]>('/api/history'),
  getHistoryItem: (id: string) => fetchApi<any>(`/api/history/${id}`),
  replayCommand: (id: string) => fetchApi<any>(`/api/history/${id}/replay`, { method: 'POST' }),
  getPlugins: () => fetchApi<any[]>('/api/plugins'),
  togglePlugin: (id: string, enabled: boolean) => fetchApi<any>(`/api/plugins/${id}/toggle`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  getWorkflows: () => fetchApi<any[]>('/api/workflows'),
  createWorkflow: (data: any) => fetchApi<any>('/api/workflows', { method: 'POST', body: JSON.stringify(data) }),
  updateWorkflow: (id: string, data: any) => fetchApi<any>(`/api/workflows/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteWorkflow: (id: string) => fetchApi<any>(`/api/workflows/${id}`, { method: 'DELETE' }),
  getSystemInfo: () => fetchApi<any>('/api/system/info'),
  getMetrics: () => fetchApi<any>('/api/system/metrics'),
  getSettings: () => fetchApi<any>('/api/settings'),
  updateSettings: (data: any) => fetchApi<any>('/api/settings', { method: 'PUT', body: JSON.stringify(data) }),
  getLogs: () => fetchApi<any[]>('/api/logs'),
};
