import { spawn, type ChildProcess } from 'node:child_process';
import { statfsSync } from 'node:fs';
import type { Exec } from '../desktop/exec.js';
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

/** Free-space warnings at 85% and 95% used, once per crossing (re-armed after dropping 3% below). */
export class DiskMonitor {
  private timer: NodeJS.Timeout | null = null;
  private readonly alerted = new Map<string, Set<number>>();

  constructor(
    private readonly notifier: Notifier,
    private readonly read: (mount: string) => { usedPercent: number; freeBytes: number } | null = readDisk,
    private readonly mounts = ['/', '/home'],
    private readonly thresholds = [85, 95],
  ) {}

  start(intervalMs = 10 * 60_000): void {
    if (this.timer) return;
    void this.check();
    this.timer = setInterval(() => void this.check(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async check(): Promise<string | null> {
    const seen = new Set<number>();
    let message: string | null = null;
    for (const mount of this.mounts) {
      const d = this.read(mount);
      if (!d || seen.has(d.freeBytes)) continue; // /home on the same partition as /
      seen.add(d.freeBytes);
      const alerted = this.alerted.get(mount) ?? new Set<number>();
      this.alerted.set(mount, alerted);
      for (const t of [...alerted]) if (d.usedPercent < t - 3) alerted.delete(t);
      const crossed = this.thresholds.filter((t) => d.usedPercent >= t && !alerted.has(t));
      if (!crossed.length) continue;
      for (const t of crossed) alerted.add(t);
      const free = d.freeBytes / 1024 ** 3;
      const where = mount === '/' ? 'Your disk' : `The ${mount} drive`;
      message = `${where} is ${Math.round(d.usedPercent)} percent full, with ${free < 10 ? free.toFixed(1) : Math.round(free)} gigabytes left. Want me to see what can be cleaned up?`;
      await this.notifier.notify(message, 'alert', Math.max(...crossed) >= 95 ? 'critical' : 'normal');
    }
    return message;
  }
}

export function readDisk(mount: string): { usedPercent: number; freeBytes: number } | null {
  try {
    const s = statfsSync(mount);
    const total = s.blocks * s.bsize;
    if (!total) return null;
    const free = s.bavail * s.bsize;
    return { usedPercent: ((total - free) / total) * 100, freeBytes: free };
  } catch {
    return null;
  }
}

/** Announces systemd units (system and user) that newly enter the failed state. */
export class ServiceMonitor {
  private timer: NodeJS.Timeout | null = null;
  private known: Set<string> | null = null;

  constructor(
    private readonly notifier: Notifier,
    private readonly exec: Exec,
  ) {}

  start(intervalMs = 5 * 60_000): void {
    if (this.timer) return;
    void this.check();
    this.timer = setInterval(() => void this.check(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async failed(): Promise<string[]> {
    const units: string[] = [];
    for (const scope of [['--user'], []]) {
      const r = await this.exec.run('systemctl', [...scope, '--failed', '--plain', '--no-legend', '--no-pager'], { timeoutMs: 10_000, allowFail: true });
      for (const line of r.stdout.split('\n')) {
        const unit = line.trim().split(/\s+/)[0];
        if (unit) units.push(`${scope.length ? 'user:' : ''}${unit}`);
      }
    }
    return units;
  }

  async check(): Promise<string | null> {
    const now = new Set(await this.failed());
    // Failures that already existed when JARVIS started are baseline, not news.
    if (this.known === null) {
      this.known = now;
      return null;
    }
    const fresh = [...now].filter((u) => !this.known!.has(u));
    this.known = now;
    if (!fresh.length) return null;
    const names = fresh.map((u) => u.replace(/^user:/, '').replace(/\.service$/, ''));
    const text =
      names.length === 1
        ? `Heads up, the ${names[0]} service just failed.`
        : `Heads up, ${names.length} services just failed: ${names.slice(0, 4).join(', ')}.`;
    await this.notifier.notify(text, 'alert', 'normal');
    return text;
  }
}

export interface DockerEvent {
  status?: string;
  Action?: string;
  Actor?: { Attributes?: Record<string, string> };
}

/** Streams Docker events and announces containers that crash (exit non-zero without being stopped). */
export class DockerMonitor {
  private child: ChildProcess | null = null;
  private stopped = false;
  private backoff = 5_000;
  private readonly recentlyStopped = new Map<string, number>();

  constructor(
    private readonly notifier: Notifier,
    private readonly spawnEvents: () => ChildProcess = () =>
      spawn('docker', ['events', '--filter', 'type=container', '--filter', 'event=die', '--filter', 'event=kill', '--filter', 'event=stop', '--format', '{{json .}}'], {
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
  ) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.child?.kill();
    this.child = null;
  }

  /** Returns the announcement for an event, if any (exported for tests). */
  handle(e: DockerEvent, now = Date.now()): string | null {
    const action = e.Action ?? e.status ?? '';
    const attrs = e.Actor?.Attributes ?? {};
    const name = attrs.name ?? 'a container';
    if (action === 'kill' || action === 'stop') {
      this.recentlyStopped.set(name, now);
      return null;
    }
    if (action !== 'die') return null;
    const code = Number(attrs.exitCode ?? '0');
    const stoppedAt = this.recentlyStopped.get(name);
    this.recentlyStopped.delete(name);
    if (code === 0 || (stoppedAt && now - stoppedAt < 30_000)) return null;
    return `The ${name} container just crashed with exit code ${code}.`;
  }

  private connect(): void {
    if (this.stopped) return;
    let child: ChildProcess;
    try {
      child = this.spawnEvents();
    } catch {
      return;
    }
    this.child = child;
    let buf = '';
    child.stdout?.on('data', (d: Buffer) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const text = this.handle(JSON.parse(line) as DockerEvent);
          if (text) void this.notifier.notify(text, 'alert', 'normal');
        } catch {
          /* not JSON */
        }
        this.backoff = 5_000;
      }
    });
    child.on('error', () => {});
    child.on('close', () => {
      if (this.stopped) return;
      const t = setTimeout(() => this.connect(), this.backoff);
      t.unref();
      this.backoff = Math.min(this.backoff * 2, 10 * 60_000);
    });
  }
}
