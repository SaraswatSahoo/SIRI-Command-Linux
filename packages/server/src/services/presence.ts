import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Exec } from '../desktop/exec.js';
import { sessionEnv } from '../desktop/exec.js';

export type PresenceState = 'present' | 'away';

/** File a hypridle listener creates while the user is idle (optional; see scripts/hypridle-jarvis.conf). */
export function idleFlagPath(): string {
  return join(sessionEnv().XDG_RUNTIME_DIR ?? '/tmp', 'jarvis', 'idle');
}

/**
 * Is the user at the laptop? Away = screen locked (hyprlock/swaylock running) or, if the optional
 * hypridle listener is installed, idle for a few minutes.
 */
export class Presence {
  private state: PresenceState = 'present';
  private presentSince = Date.now();
  private timer: NodeJS.Timeout | null = null;
  private nudgedAt = 0;
  private readonly returnHandlers: Array<(awayMs: number) => void> = [];
  private readonly nudgeHandlers: Array<(activeMinutes: number) => void> = [];
  private awaySince = 0;

  constructor(
    private readonly exec: Exec,
    private readonly breakMinutes = 0,
    private readonly idleFlag = idleFlagPath(),
  ) {}

  get current(): PresenceState {
    return this.state;
  }

  get away(): boolean {
    return this.state === 'away';
  }

  onReturn(fn: (awayMs: number) => void): void {
    this.returnHandlers.push(fn);
  }

  onBreakNudge(fn: (activeMinutes: number) => void): void {
    this.nudgeHandlers.push(fn);
  }

  async detect(): Promise<PresenceState> {
    const lock = await this.exec.run('pgrep', ['-x', 'hyprlock|swaylock|gtklock'], { timeoutMs: 3000, allowFail: true });
    if (lock.code === 0 && lock.stdout.trim()) return 'away';
    if (existsSync(this.idleFlag)) return 'away';
    return 'present';
  }

  /** Polls presence; exported for tests via `tick`. */
  start(intervalMs = 15_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(now = Date.now()): Promise<void> {
    const next = await this.detect();
    if (next !== this.state) {
      if (next === 'away') this.awaySince = now;
      else {
        this.presentSince = now;
        const awayMs = now - this.awaySince;
        for (const fn of this.returnHandlers) fn(awayMs);
      }
      this.state = next;
    }
    if (this.state === 'present' && this.breakMinutes > 0) {
      const active = (now - this.presentSince) / 60_000;
      const sinceNudge = (now - this.nudgedAt) / 60_000;
      if (active >= this.breakMinutes && sinceNudge >= this.breakMinutes) {
        this.nudgedAt = now;
        for (const fn of this.nudgeHandlers) fn(Math.round(active));
      }
    }
  }

  /** For tests. */
  idleFlagAge(): number | null {
    try {
      return Date.now() - statSync(this.idleFlag).mtimeMs;
    } catch {
      return null;
    }
  }
}
