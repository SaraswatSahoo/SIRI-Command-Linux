import type { DB } from '../db.js';
import type { Exec } from '../desktop/exec.js';
import { Hyprland, type HyprClient } from '../desktop/hyprland.js';
import { createLogger } from '../logger.js';

const log = createLogger('activity');

/** Windows that are never logged (title or class). */
const PRIVATE = /incognito|private browsing|inprivate|keepass|bitwarden|1password|proton pass|password/i;

const BROWSERS: Array<[RegExp, string]> = [
  [/google-chrome|chrome/i, 'Chrome'],
  [/chromium/i, 'Chromium'],
  [/firefox|librewolf|zen/i, 'Firefox'],
  [/brave/i, 'Brave'],
  [/vivaldi/i, 'Vivaldi'],
];
const FRIENDLY: Array<[RegExp, string]> = [
  [/^code(-oss)?$|vscodium|visual studio code/i, 'VS Code'],
  [/kitty|alacritty|foot|ghostty|wezterm|konsole|gnome-terminal|xterm/i, 'Terminal'],
  [/discord|vesktop/i, 'Discord'],
  [/spotify/i, 'Spotify'],
  [/telegram/i, 'Telegram'],
  [/obsidian/i, 'Obsidian'],
  [/nautilus|thunar|dolphin/i, 'Files'],
  [/zathura|okular|evince|papers/i, 'PDF reader'],
  [/libreoffice/i, 'LibreOffice'],
];

export interface ActivitySpan {
  id: number;
  start: string;
  end: string;
  app: string;
  /** Website for browsers, else the window title (shortened). */
  detail: string;
  project: string | null;
}

export interface WindowSample {
  app: string;
  detail: string;
  project: string | null;
}

/** Turns a window into what gets logged: friendly app name, site or title, and project. */
export function describeSample(w: Pick<HyprClient, 'class' | 'title'>, projectOf: (title: string, cwd: string | null) => string | null, cwd: string | null = null): WindowSample | null {
  if (PRIVATE.test(w.title) || PRIVATE.test(w.class)) return null;
  const browser = BROWSERS.find(([re]) => re.test(w.class))?.[1];
  if (browser) {
    // "Video title - YouTube - Google Chrome" → site "YouTube"; "Page — Mozilla Firefox" → page title.
    const parts = w.title.split(/\s[-—–|]\s/).map((p) => p.trim()).filter(Boolean);
    if (parts.length && /chrome|chromium|firefox|brave|vivaldi|mozilla/i.test(parts.at(-1)!)) parts.pop();
    const site = parts.length >= 2 ? parts.at(-1)! : parts[0] ?? '';
    return { app: browser, detail: site.slice(0, 80), project: projectOf(w.title, null) };
  }
  const app = FRIENDLY.find(([re]) => re.test(w.class))?.[1] ?? w.class;
  return { app, detail: w.title.slice(0, 80), project: projectOf(w.title, cwd) };
}

export class ActivityStore {
  constructor(private readonly db: DB) {}

  /** Extends the last span if it's the same thing and recent, otherwise starts a new one. */
  record(sample: WindowSample, at: Date, maxGapMs: number): void {
    const last = this.db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 1').get() as ActivitySpan | undefined;
    const iso = at.toISOString();
    if (last && last.app === sample.app && last.detail === sample.detail && last.project === sample.project && at.getTime() - Date.parse(last.end) <= maxGapMs) {
      this.db.prepare('UPDATE activity SET "end" = ? WHERE id = ?').run(iso, last.id);
      return;
    }
    this.db.prepare('INSERT INTO activity (start, "end", app, detail, project) VALUES (?, ?, ?, ?, ?)').run(iso, iso, sample.app, sample.detail, sample.project);
  }

  between(from: Date, to: Date): ActivitySpan[] {
    return this.db.prepare('SELECT * FROM activity WHERE "end" >= ? AND start < ? ORDER BY start').all(from.toISOString(), to.toISOString()) as unknown as ActivitySpan[];
  }

  prune(days: number, now = new Date()): number {
    const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
    return Number(this.db.prepare('DELETE FROM activity WHERE "end" < ?').run(cutoff).changes);
  }
}

export function spanMs(s: ActivitySpan, from: Date, to: Date, sampleMs: number): number {
  const start = Math.max(Date.parse(s.start), from.getTime());
  // A span covers at least one sample interval (a single sample = ~30 s of use).
  const end = Math.min(Date.parse(s.end) + sampleMs, to.getTime());
  return Math.max(0, end - start);
}

export function formatDuration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'under a minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Samples the focused window every `intervalMs` while the user is at the laptop. */
export class ActivitySampler {
  private timer: NodeJS.Timeout | null = null;
  private lastPrune = 0;

  constructor(
    private readonly exec: Exec,
    private readonly store: ActivityStore,
    private readonly isAway: () => boolean,
    private readonly projectOf: (title: string, cwd: string | null) => string | null,
    private readonly cwdOf: (pid: number | undefined) => string | null,
    readonly intervalMs = 30_000,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(now = new Date()): Promise<WindowSample | null> {
    try {
      if (this.isAway()) return null;
      const w = await new Hyprland(this.exec).activeWindow();
      if (!w) return null;
      const terminal = /kitty|alacritty|foot|ghostty|wezterm|konsole|terminal/i.test(w.class);
      const sample = describeSample(w, this.projectOf, terminal ? this.cwdOf(w.pid) : null);
      if (sample) this.store.record(sample, now, this.intervalMs * 2.5);
      if (now.getTime() - this.lastPrune > 6 * 3600_000) {
        this.lastPrune = now.getTime();
        this.store.prune(30, now);
      }
      return sample;
    } catch (err) {
      log.debug({ err }, 'Activity sample failed');
      return null;
    }
  }
}
