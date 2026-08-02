import { useEffect } from 'react';
import { socketService } from '../services/socket';
import { useMetricsStore } from '../stores/useMetricsStore';
import { useAppStore } from '../stores/useAppStore';

export function useSocket() {
  const updateMetrics = useMetricsStore((state) => state.updateMetrics);
  const addNotification = useAppStore((state) => state.addNotification);

  useEffect(() => {
    socketService.connect();

    const handleMetrics = (data: any) => {
      updateMetrics(data);
    };

    const handleNotification = (data: any) => {
      addNotification({
        type: data.type || 'info',
        message: data.message,
      });
    };

    socketService.on('metrics', handleMetrics);
    socketService.on('notification', handleNotification);

    return () => {
      socketService.off('metrics', handleMetrics);
      socketService.off('notification', handleNotification);
      socketService.disconnect();
    };
  }, [updateMetrics, addNotification]);
}
