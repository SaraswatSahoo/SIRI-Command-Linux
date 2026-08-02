// ============================================
// System & Monitoring Types
// ============================================

export interface SystemMetrics {
  cpu: CpuMetrics;
  memory: MemoryMetrics;
  disks: DiskMetrics[];
  battery: BatteryMetrics;
  network: NetworkMetrics;
  temperature: TemperatureMetrics;
  uptime: number;
  timestamp: string;
}

export interface CpuMetrics {
  loadPercent: number;
  cores: number;
  model: string;
  speed: number;
}

export interface MemoryMetrics {
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPercent: number;
}

export interface DiskMetrics {
  mount: string;
  filesystem: string;
  totalBytes: number;
  usedBytes: number;
  usedPercent: number;
}

export interface BatteryMetrics {
  hasBattery: boolean;
  isCharging: boolean;
  percent: number;
  timeRemaining: number | null;
}

export interface NetworkMetrics {
  interfaceName: string;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  ipAddress: string;
  ssid?: string;
}

export interface TemperatureMetrics {
  cpuTemp: number | null;
  gpuTemp: number | null;
}
