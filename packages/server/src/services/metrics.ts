import si from 'systeminformation';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { uptime } from 'node:os';
import type { SystemMetrics } from '@siri-command/shared';
import type { EventBus } from '../events.js';
import { createLogger } from '../logger.js';

const log = createLogger('metrics');
const PS = '/sys/class/power_supply';

export interface BatteryInfo {
  percent: number;
  charging: boolean;
  full: boolean;
  present: boolean;
}

/** Reads the battery straight from sysfs (works for BAT0, BAT1, CMB0…). Null on desktops. */
export function readBattery(root = PS): BatteryInfo | null {
  try {
    const bats = readdirSync(root).filter((n) => {
      try {
        return readFileSync(join(root, n, 'type'), 'utf8').trim() === 'Battery' && existsSync(join(root, n, 'capacity'));
      } catch {
        return false;
      }
    });
    if (!bats.length) return null;
    let total = 0;
    let charging = false;
    let full = true;
    for (const b of bats) {
      total += Number(readFileSync(join(root, b, 'capacity'), 'utf8').trim());
      const status = readFileSync(join(root, b, 'status'), 'utf8').trim();
      if (status === 'Charging') charging = true;
      if (status !== 'Full' && status !== 'Not charging') full = false;
    }
    return { percent: Math.round(total / bats.length), charging, full, present: true };
  } catch {
    return null;
  }
}

export function acOnline(root = PS): boolean | null {
  try {
    const ac = readdirSync(root).find((n) => {
      try {
        return readFileSync(join(root, n, 'type'), 'utf8').trim() === 'Mains';
      } catch {
        return false;
      }
    });
    return ac ? readFileSync(join(root, ac, 'online'), 'utf8').trim() === '1' : null;
  } catch {
    return null;
  }
}

export async function collectMetrics(): Promise<SystemMetrics> {
  const [load, mem, disks, temp] = await Promise.allSettled([si.currentLoad(), si.mem(), si.fsSize(), si.cpuTemperature()]);
  const root = disks.status === 'fulfilled' ? (disks.value.find((d) => d.mount === '/') ?? disks.value[0]) : undefined;
  const battery = readBattery();
  const memTotal = mem.status === 'fulfilled' ? mem.value.total : 0;
  const memUsed = mem.status === 'fulfilled' ? mem.value.active : 0;
  const t = temp.status === 'fulfilled' ? temp.value.main : null;
  return {
    cpu: load.status === 'fulfilled' ? Math.round(load.value.currentLoad * 10) / 10 : 0,
    memory: { total: memTotal, used: memUsed, percent: memTotal ? Math.round((memUsed / memTotal) * 1000) / 10 : 0 },
    disk: { total: root?.size ?? 0, used: root?.used ?? 0, percent: root ? Math.round(root.use * 10) / 10 : 0 },
    temperature: typeof t === 'number' && t > 0 ? Math.round(t) : null,
    battery: battery ? { percent: battery.percent, charging: battery.charging || battery.full, present: true } : null,
    uptimeSeconds: Math.round(uptime()),
    timestamp: new Date().toISOString(),
  };
}

/** Pushes metrics to dashboards every few seconds, but only while someone is watching. */
export class MetricsBroadcaster {
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly events: EventBus) {}

  setWatching(watching: boolean): void {
    if (watching && !this.timer) {
      this.timer = setInterval(() => {
        collectMetrics()
          .then((m) => this.events.emit('metrics:update', m))
          .catch((err: Error) => log.debug({ err: err.message }, 'metrics failed'));
      }, 3000);
      this.timer.unref();
    } else if (!watching && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
