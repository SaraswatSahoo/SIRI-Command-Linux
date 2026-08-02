import si from 'systeminformation';

export class MonitoringService {
  async getSystemMetrics() {
    const cpu = await si.currentLoad();
    const mem = await si.mem();
    return {
      cpu: cpu.currentLoad,
      memory: {
        total: mem.total,
        used: mem.active
      }
    };
  }

  setWebSocket(io: any) {
    // Optionally start a polling interval to emit metrics
    setInterval(async () => {
      try {
        const metrics = await this.getSystemMetrics();
        io.emit('metrics:update', metrics);
      } catch (e) {
        // ignore
      }
    }, 2000);
  }
}
