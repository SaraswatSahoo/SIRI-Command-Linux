import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '../services/api';

export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: api.getHealth });
export const useDevices = () => useQuery({ queryKey: ['devices'], queryFn: api.getDevices });
export const useHistory = () => useQuery({ queryKey: ['history'], queryFn: api.getHistory });
export const usePlugins = () => useQuery({ queryKey: ['plugins'], queryFn: api.getPlugins });
export const useWorkflows = () => useQuery({ queryKey: ['workflows'], queryFn: api.getWorkflows });
export const useMetrics = () => useQuery({ queryKey: ['metrics'], queryFn: api.getMetrics, refetchInterval: 5000 });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: api.getSettings });

export const useSendCommand = () => {
  return useMutation({
    mutationFn: (cmd: string) => api.sendCommand(cmd),
  });
};
