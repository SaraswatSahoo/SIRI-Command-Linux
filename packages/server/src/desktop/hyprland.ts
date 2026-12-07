import type { Exec } from './exec.js';
import { ToolError } from '../tools/types.js';

export interface HyprClient {
  address: string;
  class: string;
  initialClass: string;
  title: string;
  workspace: { id: number; name: string };
  focusHistoryID: number;
  pid: number;
  fullscreen: number | boolean;
}

export class Hyprland {
  constructor(private readonly exec: Exec) {}

  available(): boolean {
    return this.exec.has('hyprctl');
  }

  private async json<T>(what: string): Promise<T> {
    if (!this.available()) throw new ToolError('Window management needs Hyprland (hyprctl not found).');
    const r = await this.exec.run('hyprctl', ['-j', what], { timeoutMs: 5000 });
    try {
      return JSON.parse(r.stdout) as T;
    } catch {
      throw new ToolError(`Hyprland returned something unexpected (${r.stdout.slice(0, 80)}). Is Hyprland running?`);
    }
  }

  async clients(): Promise<HyprClient[]> {
    const list = await this.json<HyprClient[]>('clients');
    // Ignore unmapped/special entries without a class or title.
    return list.filter((c) => c.address && (c.class || c.title));
  }

  async activeWindow(): Promise<HyprClient | null> {
    try {
      const w = await this.json<Partial<HyprClient>>('activewindow');
      return w && w.address ? (w as HyprClient) : null;
    } catch {
      return null;
    }
  }

  async dispatch(...args: string[]): Promise<void> {
    const r = await this.exec.run('hyprctl', ['dispatch', ...args], { timeoutMs: 5000 });
    if (!/^ok\b/i.test(r.stdout.trim())) {
      throw new ToolError(`Hyprland refused "${args.join(' ')}": ${r.stdout.trim() || 'no response'}`);
    }
  }

  /** Finds windows whose class or title matches a spoken description. Most recently focused first. */
  async findWindows(query: string): Promise<HyprClient[]> {
    const q = query.toLowerCase().trim();
    const words = q.split(/\s+/).filter((w) => w.length > 1);
    const clients = await this.clients();
    const scored = clients
      .map((c) => {
        const cls = `${c.class} ${c.initialClass}`.toLowerCase();
        const title = c.title.toLowerCase();
        let score = 0;
        if (cls.split(/[\s.]+/).includes(q.replace(/\s+/g, ''))) score = 100;
        else if (cls.includes(q.replace(/\s+/g, ''))) score = 80;
        else if (title.includes(q)) score = 70;
        else if (words.length && words.every((w) => title.includes(w) || cls.includes(w))) score = 60;
        return { c, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.c.focusHistoryID - b.c.focusHistoryID);
    return scored.map((x) => x.c);
  }
}

export function describeWindow(c: HyprClient): string {
  const title = c.title.length > 60 ? `${c.title.slice(0, 57)}…` : c.title;
  return `${c.class || c.initialClass}: "${title}" (workspace ${c.workspace.name || c.workspace.id})`;
}
