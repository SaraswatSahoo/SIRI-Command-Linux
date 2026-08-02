import { create } from 'zustand';
import { api } from '../services/api';

interface DeviceStore {
  devices: any[];
  selectedDevice: string | null;
  fetchDevices: () => Promise<void>;
  selectDevice: (id: string) => void;
}

export const useDeviceStore = create<DeviceStore>((set) => ({
  devices: [],
  selectedDevice: null,
  fetchDevices: async () => {
    try {
      const devices = await api.getDevices();
      set({ devices });
    } catch (e) {
      console.error(e);
    }
  },
  selectDevice: (id) => set({ selectedDevice: id }),
}));
