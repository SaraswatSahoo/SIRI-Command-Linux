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

/** A compositor action, written in whichever syntax the running Hyprland speaks. */
export type HyprAction =
  | { kind: 'focus_window'; address: string }
  | { kind: 'close_window'; address: string }
  | { kind: 'workspace'; id: number }
  | { kind: 'move_to_workspace'; address: string; workspace: number; follow: boolean }
  | { kind: 'fullscreen'; mode: 'fullscreen' | 'maximized' }
  | { kind: 'toggle_float' }
  | { kind: 'pin' }
  | { kind: 'shortcut'; mods: string; key: string; address: string }
  | { kind: 'cursor_move'; x: number; y: number };

/** A Lua string literal (Hyprland 0.56+ takes dispatchers as Lua). */
export function luaString(s: string): string {
  return `"${s.replace(/[\\"\x00-\x1f\x7f]/g, (c) => (c === '\\' ? '\\\\' : c === '"' ? '\\"' : `\\${String(c.charCodeAt(0)).padStart(3, '0')}`))}"`;
}

const ADDRESS = /^0x[0-9a-f]+$/i;

/** Legacy `hyprctl dispatch name args` form. */
export function legacyDispatch(a: HyprAction): string[] {
  switch (a.kind) {
    case 'focus_window':
      return ['focuswindow', `address:${a.address}`];
    case 'close_window':
      return ['closewindow', `address:${a.address}`];
    case 'workspace':
      return ['workspace', String(a.id)];
    case 'move_to_workspace':
      return [a.follow ? 'movetoworkspace' : 'movetoworkspacesilent', `${a.workspace},address:${a.address}`];
    case 'fullscreen':
      return ['fullscreen', a.mode === 'fullscreen' ? '0' : '1'];
    case 'toggle_float':
      return ['togglefloating'];
    case 'pin':
      return ['pin'];
    case 'shortcut':
      return ['sendshortcut', `${a.mods},${a.key},address:${a.address}`];
    case 'cursor_move':
      return ['movecursor', `${Math.round(a.x)} ${Math.round(a.y)}`];
  }
}

/** Lua form for Hyprland with a hyprland.lua config. Always names the target window explicitly. */
export function luaDispatch(a: HyprAction): string {
  const win = (addr: string) => `window = ${luaString(`address:${addr}`)}`;
  switch (a.kind) {
    case 'focus_window':
      return `hl.dsp.focus({ ${win(a.address)} })`;
    case 'close_window':
      return `hl.dsp.window.close({ ${win(a.address)} })`;
    case 'workspace':
      return `hl.dsp.focus({ workspace = ${a.id} })`;
    case 'move_to_workspace':
      return `hl.dsp.window.move({ workspace = ${a.workspace}, follow = ${a.follow}, ${win(a.address)} })`;
    case 'fullscreen':
      return `hl.dsp.window.fullscreen({ mode = ${luaString(a.mode)}, action = "toggle" })`;
    case 'toggle_float':
      return `hl.dsp.window.float({ action = "toggle" })`;
    case 'pin':
      return `hl.dsp.window.pin()`;
    case 'cursor_move':
      return `hl.dsp.cursor.move({ x = ${Math.round(a.x)}, y = ${Math.round(a.y)} })`;
    case 'shortcut':
      return `hl.dsp.send_shortcut({ mods = ${luaString(a.mods)}, key = ${luaString(a.key)}, ${win(a.address)} })`;
  }
}

export interface HyprMonitor {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  focused: boolean;
  transform?: number;
}

export class Hyprland {
  /** Shared across instances: whether this Hyprland takes Lua dispatchers. */
  private static lua: boolean | null = null;

  constructor(private readonly exec: Exec) {}

  /** For tests. */
  static resetSyntaxCache(): void {
    Hyprland.lua = null;
  }

  private async usesLua(): Promise<boolean> {
    if (Hyprland.lua !== null) return Hyprland.lua;
    const r = await this.exec.run('hyprctl', ['dispatch', 'hl.dsp.no_op()'], { timeoutMs: 5000, allowFail: true });
    Hyprland.lua = /^ok\b/i.test(r.stdout.trim());
    return Hyprland.lua;
  }

  /** Runs a compositor action in the syntax this Hyprland understands. */
  async act(a: HyprAction): Promise<void> {
    if ('address' in a && !ADDRESS.test(a.address)) throw new ToolError('Invalid window address.');
    if (!this.available()) throw new ToolError('Window management needs Hyprland (hyprctl not found).');
    const args = (await this.usesLua()) ? [luaDispatch(a)] : legacyDispatch(a);
    const r = await this.exec.run('hyprctl', ['dispatch', ...args], { timeoutMs: 5000, allowFail: true });
    const out = r.stdout.trim();
    if (!/^ok\b/i.test(out)) throw new ToolError(`Hyprland refused that: ${out.split('\n')[0] || 'no response'}`);
  }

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

  async monitors(): Promise<HyprMonitor[]> {
    return this.json<HyprMonitor[]>('monitors');
  }

  async cursor(): Promise<{ x: number; y: number }> {
    const r = await this.exec.run('hyprctl', ['-j', 'cursorpos'], { timeoutMs: 5000 });
    return JSON.parse(r.stdout) as { x: number; y: number };
  }

  async activeWindow(): Promise<HyprClient | null> {
    try {
      const w = await this.json<Partial<HyprClient>>('activewindow');
      return w && w.address ? (w as HyprClient) : null;
    } catch {
      return null;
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
