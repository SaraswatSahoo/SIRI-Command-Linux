import { z } from 'zod';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { defineTool, ToolError } from './types.js';
import { resolveHomePath } from './files.js';
import { human } from './care.js';

const group = 'System care';

const CATEGORIES: Record<string, string[]> = {
  Documents: ['pdf', 'doc', 'docx', 'odt', 'txt', 'md', 'rtf', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp', 'epub', 'tex'],
  Images: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'heif', 'bmp', 'tif', 'tiff', 'avif', 'ico'],
  Videos: ['mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v', 'wmv', 'flv'],
  Audio: ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus', 'aac', 'wma'],
  Archives: ['zip', 'tar', 'gz', 'tgz', 'xz', 'bz2', '7z', 'rar', 'zst', 'iso'],
  Installers: ['deb', 'rpm', 'appimage', 'exe', 'msi', 'dmg', 'apk', 'run', 'flatpakref'],
  Code: ['js', 'ts', 'tsx', 'jsx', 'py', 'json', 'html', 'css', 'sh', 'ipynb', 'java', 'c', 'cpp', 'h', 'go', 'rs', 'sql', 'yml', 'yaml', 'toml', 'xml'],
};
const PARTIAL = /\.(part|crdownload|download|tmp|partial)$/i;
const RECENT_MS = 10 * 60_000;
const BIG_BYTES = 100 * 1024 ** 2;
const OLD_MS = 60 * 24 * 3600_000;

export function categoryOf(file: string): string | null {
  const ext = extname(file).slice(1).toLowerCase();
  for (const [cat, exts] of Object.entries(CATEGORIES)) if (exts.includes(ext)) return cat;
  return null;
}

export interface TidyPlan {
  folder: string;
  moves: Array<{ from: string; to: string; category: string }>;
  duplicates: string[][];
  bigOld: Array<{ path: string; bytes: number; days: number }>;
  skipped: number;
}

async function sha256(path: string): Promise<string> {
  const h = createHash('sha256');
  await new Promise<void>((res, rej) => createReadStream(path).on('data', (d) => h.update(d)).on('end', () => res()).on('error', rej));
  return h.digest('hex');
}

function freeName(dir: string, name: string, taken: Set<string>): string {
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let candidate = join(dir, name);
  for (let i = 1; existsSync(candidate) || taken.has(candidate); i++) candidate = join(dir, `${stem} (${i})${ext}`);
  taken.add(candidate);
  return candidate;
}

/** Looks at the top level of a folder (files only) and plans a tidy-up. Changes nothing. */
export async function planTidy(folder: string, now = Date.now()): Promise<TidyPlan> {
  const plan: TidyPlan = { folder, moves: [], duplicates: [], bigOld: [], skipped: 0 };
  const taken = new Set<string>();
  const bySize = new Map<number, string[]>();
  for (const name of readdirSync(folder).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(folder, name);
    let st;
    try {
      st = statSync(path);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;
    if (PARTIAL.test(name) || now - st.mtimeMs < RECENT_MS) {
      plan.skipped++;
      continue; // still downloading or just saved
    }
    if (st.size > 0) bySize.set(st.size, [...(bySize.get(st.size) ?? []), path]);
    if (st.size >= BIG_BYTES && now - st.mtimeMs >= OLD_MS) {
      plan.bigOld.push({ path, bytes: st.size, days: Math.floor((now - st.mtimeMs) / 86_400_000) });
    }
    const category = categoryOf(name);
    if (category) plan.moves.push({ from: path, to: freeName(join(folder, category), name, taken), category });
  }
  for (const group of bySize.values()) {
    if (group.length < 2) continue;
    const byHash = new Map<string, string[]>();
    for (const p of group) {
      const h = await sha256(p);
      byHash.set(h, [...(byHash.get(h) ?? []), p]);
    }
    for (const same of byHash.values()) if (same.length > 1) plan.duplicates.push(same.sort((a, b) => a.length - b.length));
  }
  return plan;
}

/** Moves the planned files and writes an undo log. Returns the log path. */
export function applyTidy(plan: TidyPlan, logDir: string, now = new Date()): { moved: number; log: string; plan: TidyPlan } {
  mkdirSync(logDir, { recursive: true });
  const done: Array<{ from: string; to: string }> = [];
  for (const m of plan.moves) {
    if (!existsSync(m.from) || existsSync(m.to)) continue;
    mkdirSync(join(m.to, '..'), { recursive: true });
    renameSync(m.from, m.to);
    done.push({ from: m.from, to: m.to });
  }
  const log = join(logDir, `tidy-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(log, JSON.stringify({ folder: plan.folder, moves: done }, null, 1));
  // Duplicates and big old files are now in their new folders: report them there.
  const where = new Map(done.map((m) => [m.from, m.to]));
  const at = (p: string) => where.get(p) ?? p;
  const after: TidyPlan = {
    ...plan,
    moves: [],
    duplicates: plan.duplicates.map((g) => g.map(at)),
    bigOld: plan.bigOld.map((b) => ({ ...b, path: at(b.path) })),
  };
  return { moved: done.length, log, plan: after };
}

/** Puts files back from the most recent tidy log. */
export function undoTidy(logDir: string): { restored: number; folder: string } {
  const logs = existsSync(logDir) ? readdirSync(logDir).filter((f) => /^tidy-.*\.json$/.test(f)).sort() : [];
  const last = logs.at(-1);
  if (!last) throw new ToolError("There's no tidy-up to undo.");
  const path = join(logDir, last);
  const data = JSON.parse(readFileSync(path, 'utf8')) as { folder: string; moves: Array<{ from: string; to: string }> };
  let restored = 0;
  for (const m of data.moves.reverse()) {
    if (existsSync(m.to) && !existsSync(m.from)) {
      renameSync(m.to, m.from);
      restored++;
    }
  }
  renameSync(path, `${path}.undone`);
  return { restored, folder: data.folder };
}

export function describePlan(plan: TidyPlan, home = homedir()): string {
  const short = (p: string) => p.replace(home, '~');
  const counts = new Map<string, number>();
  for (const m of plan.moves) counts.set(m.category, (counts.get(m.category) ?? 0) + 1);
  const parts: string[] = [];
  parts.push(
    plan.moves.length
      ? `Would sort ${plan.moves.length} files: ${[...counts].map(([c, n]) => `${n} into ${c}`).join(', ')}.`
      : 'Nothing to sort; the loose files are already in folders or have unknown types.',
  );
  if (plan.duplicates.length) {
    const sizeOf = (p: string) => {
      try {
        return statSync(p).size;
      } catch {
        return 0;
      }
    };
    const wasted = plan.duplicates.reduce((s, g) => s + sizeOf(g[0]!) * (g.length - 1), 0);
    parts.push(
      `Found ${plan.duplicates.length} set${plan.duplicates.length === 1 ? "" : "s"} of duplicates (${human(wasted)} wasted):\n` +
        plan.duplicates.slice(0, 15).map((g) => `  keep ${short(g[0]!)}; extra: ${g.slice(1).map(short).join(', ')}`).join('\n'),
    );
  }
  if (plan.bigOld.length) {
    parts.push(`Large files untouched for 60+ days:\n${plan.bigOld.slice(0, 15).map((b) => `  ${short(b.path)} (${human(b.bytes)}, ${b.days} days)`).join('\n')}`);
  }
  if (plan.skipped) parts.push(`(${plan.skipped} files skipped because they are still downloading or were just saved.)`);
  return parts.join('\n\n');
}

const tidyLogDir = () => join(homedir(), '.local', 'share', 'jarvis', 'tidy');

export const tidyTools = [
  defineTool({
    name: 'tidy_downloads',
    group,
    description:
      'Tidy a messy folder (default ~/Downloads): sort loose files into Documents/Images/Videos/Audio/Archives/Installers/Code ' +
      'subfolders, and report duplicate files and big old files. Call with apply=false first to see the plan, then apply=true to move. ' +
      'Moving can be undone with undo_tidy. It never deletes anything; use trash_files for that.',
    input: z.object({ folder: z.string().max(500).default('~/Downloads'), apply: z.boolean().default(false) }),
    risk: 'safe',
    async run({ folder, apply }) {
      const dir = resolveHomePath(folder);
      const plan = await planTidy(dir);
      if (!apply) return describePlan(plan);
      const { moved, plan: after } = applyTidy(plan, tidyLogDir());
      const extra = after.duplicates.length || after.bigOld.length ? '\n\n' + describePlan(after).split('\n\n').slice(1).join('\n\n') : '';
      return `Sorted ${moved} files into subfolders of ${dir.replace(homedir(), '~')}. Say "undo the tidy-up" to put them back.${extra}`;
    },
  }),

  defineTool({
    name: 'undo_tidy',
    group,
    description: 'Undo the most recent tidy_downloads: move the files back where they were.',
    input: z.object({}),
    risk: 'safe',
    async run() {
      const { restored, folder } = undoTidy(tidyLogDir());
      return `Moved ${restored} files back into ${folder.replace(homedir(), '~')}.`;
    },
  }),

  defineTool({
    name: 'trash_files',
    group,
    description: 'Move files or folders in the home folder to the Trash (recoverable from the Trash). E.g. duplicate or old files found by tidy_downloads.',
    input: z.object({ paths: z.array(z.string().max(1000)).min(1).max(200) }),
    risk: 'confirm',
    describe: ({ paths }) => (paths.length === 1 ? `move ${basename(paths[0]!)} to the Trash` : `move ${paths.length} files to the Trash`),
    async run({ paths }, ctx) {
      const real = paths.map((p) => resolveHomePath(p));
      const home = homedir();
      if (real.some((p) => p === home)) throw new ToolError("I won't trash your whole home folder.");
      let bytes = 0;
      for (const p of real) {
        try {
          bytes += statSync(p).size;
        } catch {
          /* ignore */
        }
      }
      await ctx.exec.run('gio', ['trash', '--', ...real], { timeoutMs: 60_000 });
      return `Moved ${real.length} item${real.length === 1 ? '' : 's'} (${human(bytes)}) to the Trash.`;
    },
  }),
];
