import { create } from 'zustand';
import { Notification } from '../types';

interface AppStore {
  sidebarCollapsed: boolean;
  notifications: Notification[];
  toggleSidebar: () => void;
  addNotification: (notification: Omit<Notification, 'id' | 'timestamp'>) => void;
  dismissNotification: (id: string) => void;
}

export const useAppStore = create<AppStore>((set) => ({
  sidebarCollapsed: false,
  notifications: [],
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  addNotification: (notif) => set((state) => ({
    notifications: [...state.notifications, { ...notif, id: Math.random().toString(), timestamp: Date.now() }]
  })),
  dismissNotification: (id) => set((state) => ({
    notifications: state.notifications.filter((n) => n.id !== id)
  })),
}));
