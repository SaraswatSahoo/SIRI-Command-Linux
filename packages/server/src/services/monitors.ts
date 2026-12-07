import { readBattery, type BatteryInfo } from './metrics.js';
import type { Notifier } from './notifier.js';

/**
 * Watches for things worth telling the user about without being asked.
 * Each alert fires once per discharge cycle, not every minute.
 */
export class BatteryMonitor {
  private timer: NodeJS.Timeout | null = null;
  private alerted = new Set<number>();

  constructor(
    private readonly notifier: Notifier,
    private readonly read: () => BatteryInfo | null = readBattery,
    private readonly thresholds = [20, 10, 5],
  ) {}

  start(intervalMs = 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.check(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async check(): Promise<string | null> {
    const b = this.read();
    if (!b) return null;
    if (b.charging || b.full) {
      this.alerted.clear();
      return null;
    }
    const crossed = this.thresholds.filter((t) => b.percent <= t && !this.alerted.has(t));
    if (!crossed.length) return null;
    for (const t of crossed) this.alerted.add(t);
    const lowest = Math.min(...crossed);
    const text =
      lowest <= 5
        ? `Battery is critically low at ${b.percent} percent. Please plug in now or save your work.`
        : `Heads up, the battery is at ${b.percent} percent. You might want to plug in.`;
    await this.notifier.notify(text, 'alert', lowest <= 10 ? 'critical' : 'normal');
    return text;
  }
}
