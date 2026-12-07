import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { homedir } from 'node:os';
import type { Exec } from './exec.js';

export interface DesktopApp {
  /** Desktop file ID, e.g. "org.gnome.Nautilus.desktop". */
  id: string;
  name: string;
  genericName: string;
  keywords: string[];
  categories: string[];
  /** Executable name from Exec= (first token, basename). */
  binary: string;
  wmClass: string;
  noDisplay: boolean;
}

const SAFE_ID = /^[A-Za-z0-9._@+-]+\.desktop$/;

export function applicationDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = homedir();
  const dataHome = env.XDG_DATA_HOME || join(home, '.local/share');
  const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean);
  const dirs = [
    join(dataHome, 'applications'),
    join(dataHome, 'flatpak/exports/share/applications'),
    ...dataDirs.map((d) => join(d, 'applications')),
    '/var/lib/flatpak/exports/share/applications',
  ];
  return [...new Set(dirs)].filter((d) => existsSync(d));
}

/** Parses the [Desktop Entry] group of a .desktop file. Returns null for hidden/non-app entries. */
export function parseDesktopEntry(id: string, text: string): DesktopApp | null {
  if (!SAFE_ID.test(id)) return null;
  const fields: Record<string, string> = {};
  let inMain = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inMain = line === '[Desktop Entry]';
      continue;
    }
    if (!inMain || !line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    // Only unlocalized keys (Name, not Name[de]).
    if (key.includes('[')) continue;
    fields[key] = line.slice(eq + 1).trim();
  }
  if ((fields.Type ?? 'Application') !== 'Application') return null;
  if (fields.Hidden === 'true' || !fields.Name) return null;
  const exec = fields.Exec ?? '';
  const firstToken = exec.replace(/^env\s+(\S+=\S+\s+)*/, '').split(/\s+/)[0] ?? '';
  return {
    id,
    name: fields.Name,
    genericName: fields.GenericName ?? '',
    keywords: (fields.Keywords ?? '').split(';').map((k) => k.trim()).filter(Boolean),
    categories: (fields.Categories ?? '').split(';').map((k) => k.trim()).filter(Boolean),
    binary: firstToken.split('/').pop()?.replace(/^"|"$/g, '') ?? '',
    wmClass: fields.StartupWMClass ?? '',
    noDisplay: fields.NoDisplay === 'true',
  };
}

function walk(dir: string, out: string[], depth = 0): void {
  if (depth > 3) return;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const full = join(dir, name);
    try {
      const st = statSync(full);
      if (st.isDirectory()) walk(full, out, depth + 1);
      else if (name.endsWith('.desktop')) out.push(full);
    } catch {
      /* broken symlink */
    }
  }
}

export function scanApplications(dirs = applicationDirs()): DesktopApp[] {
  const byId = new Map<string, DesktopApp>();
  for (const dir of dirs) {
    const files: string[] = [];
    walk(dir, files);
    for (const file of files) {
      const id = relative(dir, file).split('/').join('-');
      if (byId.has(id) || !SAFE_ID.test(id)) continue; // earlier dirs (user) override later (system)
      try {
        const app = parseDesktopEntry(id, readFileSync(file, 'utf8'));
        if (app) byId.set(id, app);
      } catch {
        /* unreadable file */
      }
    }
  }
  return [...byId.values()];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Spoken names people use that don't match the app's own name. */
const ALIASES: Record<string, string[]> = {
  vscode: ['code', 'visualstudiocode'],
  visualstudiocode: ['code'],
  code: ['code', 'visualstudiocode'],
  files: ['filemanager'],
  filemanager: ['filemanager'],
  explorer: ['filemanager'],
  chrome: ['googlechrome'],
  googlechrome: ['googlechrome'],
  settings: ['settings', 'systemsettings', 'controlcenter'],
  calculator: ['calculator'],
  musicplayer: ['music'],
  spotify: ['spotify'],
  discord: ['discord'],
};

export interface AppMatch {
  app: DesktopApp;
  score: number;
}

export function rankApps(query: string, apps: DesktopApp[]): AppMatch[] {
  const q = norm(query.replace(/\b(app|application|the|my|please)\b/gi, ''));
  if (!q) return [];
  const targets = new Set([q, ...(ALIASES[q] ?? [])]);
  const results: AppMatch[] = [];
  for (const app of apps) {
    const name = norm(app.name);
    const idBase = norm(app.id.replace(/\.desktop$/, '').split('.').pop() ?? '');
    const fullId = norm(app.id.replace(/\.desktop$/, ''));
    const bin = norm(app.binary);
    const generic = norm(app.genericName);
    let score = 0;
    for (const t of targets) {
      if (name === t) score = Math.max(score, 100);
      else if (fullId === t || idBase === t) score = Math.max(score, 95);
      else if (bin === t) score = Math.max(score, 90);
      else if (name.startsWith(t)) score = Math.max(score, 80);
      else if (t.length >= 3 && name.includes(t)) score = Math.max(score, 70);
      else if (generic && (generic === t || generic.includes(t))) score = Math.max(score, 60);
      else if (app.keywords.some((k) => norm(k) === t)) score = Math.max(score, 60);
      else if (app.categories.some((c) => norm(c) === t)) score = Math.max(score, 55);
    }
    if (score === 0) continue;
    if (app.noDisplay) score -= 30; // helper entries (URL handlers etc.) rarely what you mean
    results.push({ app, score });
  }
  return results.sort((a, b) => b.score - a.score || a.app.name.length - b.app.name.length);
}

export class AppCatalog {
  private apps: DesktopApp[] = [];
  private loadedAt = 0;
  private uwsmCheckedAt = 0;
  private uwsmActive = false;

  constructor(
    private readonly exec: Exec,
    private readonly scan: () => DesktopApp[] = () => scanApplications(),
  ) {}

  list(): DesktopApp[] {
    // Re-scan at most once a minute so newly installed apps show up.
    if (Date.now() - this.loadedAt > 60_000) {
      this.apps = this.scan();
      this.loadedAt = Date.now();
    }
    return this.apps;
  }

  invalidate(): void {
    this.loadedAt = 0;
  }

  async defaultBrowserId(): Promise<string | undefined> {
    try {
      const r = await this.exec.run('xdg-settings', ['get', 'default-web-browser'], { timeoutMs: 3000 });
      return SAFE_ID.test(r.stdout) ? r.stdout : undefined;
    } catch {
      return undefined;
    }
  }

  /** Finds the best application for a spoken name. */
  async resolve(query: string): Promise<{ app?: DesktopApp; suggestions: string[] }> {
    const apps = this.list();
    const q = norm(query);
    if (['browser', 'webbrowser', 'internet'].includes(q)) {
      const id = await this.defaultBrowserId();
      const app = apps.find((a) => a.id === id);
      if (app) return { app, suggestions: [] };
    }
    if (['terminal', 'console', 'shell'].includes(q)) {
      const preferred = ['kitty.desktop', 'org.wezfurlong.wezterm.desktop', 'Alacritty.desktop', 'foot.desktop', 'com.mitchellh.ghostty.desktop'];
      const app = preferred.map((id) => apps.find((a) => a.id === id)).find(Boolean) ?? rankApps('terminalemulator', apps)[0]?.app;
      if (app) return { app, suggestions: [] };
    }
    const ranked = rankApps(query, apps);
    const best = ranked[0];
    if (best && best.score >= 55) return { app: best.app, suggestions: [] };
    return { suggestions: ranked.slice(0, 5).map((m) => m.app.name) };
  }

  private async isUwsmSession(): Promise<boolean> {
    if (Date.now() - this.uwsmCheckedAt < 60_000) return this.uwsmActive;
    this.uwsmCheckedAt = Date.now();
    if (!this.exec.has('uwsm')) return (this.uwsmActive = false);
    try {
      const r = await this.exec.run('uwsm', ['check', 'is-active'], { timeoutMs: 3000, allowFail: true });
      this.uwsmActive = r.code === 0;
    } catch {
      this.uwsmActive = false;
    }
    return this.uwsmActive;
  }

  /**
   * Launches a desktop entry so that it belongs to the user session, not to this
   * server (it keeps running if the server restarts). The ID is validated, never
   * free text from the model.
   */
  async launch(app: DesktopApp, extraArgs: string[] = []): Promise<void> {
    if (!SAFE_ID.test(app.id)) throw new Error(`Refusing to launch unsafe desktop id "${app.id}".`);
    if (await this.isUwsmSession()) {
      // -t service: systemd starts the unit and uwsm returns immediately (a scope would block).
      await this.exec.run('uwsm', ['app', '-t', 'service', '-S', 'both', '--', app.id, ...extraArgs], { timeoutMs: 15_000 });
      return;
    }
    if (extraArgs.length === 0 && this.exec.has('hyprctl')) {
      const r = await this.exec.run('hyprctl', ['dispatch', 'exec', `gtk-launch ${app.id}`], { timeoutMs: 5000 });
      if (/^ok/i.test(r.stdout)) return;
    }
    await this.exec.launch('gtk-launch', [app.id, ...extraArgs]);
  }
}
