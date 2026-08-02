import { create } from 'zustand';
import { api } from '../services/api';

interface CommandStore {
  currentCommand: string;
  isExecuting: boolean;
  executionResult: any | null;
  history: any[];
  setCommand: (cmd: string) => void;
  execute: (cmd: string) => Promise<void>;
  clearResult: () => void;
  setHistory: (history: any[]) => void;
}

export const useCommandStore = create<CommandStore>((set) => ({
  currentCommand: '',
  isExecuting: false,
  executionResult: null,
  history: [],
  setCommand: (cmd) => set({ currentCommand: cmd }),
  execute: async (cmd) => {
    set({ isExecuting: true, executionResult: null });
    try {
      const result = await api.sendCommand(cmd);
      set({ executionResult: result });
    } catch (error) {
      set({ executionResult: { status: 'error', error: String(error) } });
    } finally {
      set({ isExecuting: false });
    }
  },
  clearResult: () => set({ executionResult: null }),
  setHistory: (history) => set({ history }),
}));
