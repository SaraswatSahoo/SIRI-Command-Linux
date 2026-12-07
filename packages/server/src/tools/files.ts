import { z } from 'zod';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve, basename } from 'node:path';
import { defineTool, ToolError } from './types.js';

const group = 'Files';

/**
 * Resolves a user path ("~/Downloads", "Documents/x.txt") and ensures it stays inside
 * the home directory, following symlinks so a link can't escape it.
 */
export function resolveHomePath(input: string, home = homedir(), mustExist = true): string {
  let p = input.trim();
  if (p === '~') p = home;
  else if (p.startsWith('~/')) p = join(home, p.slice(2));
  else if (!isAbsolute(p)) p = join(home, p);
  p = resolve(p);
  let real: string;
  if (existsSync(p)) {
    real = realpathSync(p);
  } else {
    if (mustExist) throw new ToolError(`"${input}" does not exist.`);
    // For new files, check the nearest existing parent.
    let parent = dirname(p);
    while (!existsSync(parent) && parent !== dirname(parent)) parent = dirname(parent);
    real = join(realpathSync(parent), p.slice(parent.length));
  }
  const homeReal = realpathSync(home);
  if (real !== homeReal && !real.startsWith(`${homeReal}/`)) {
    throw new ToolError('For safety I can only work with files inside your home folder.');
  }
  return real;
}

const human = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`);

export const fileTools = [
  defineTool({
    name: 'find_files',
    group,
    description: 'Find files or folders in the home folder whose name contains some text (case-insensitive). Skips hidden folders.',
    input: z.object({
      name: z.string().min(1).max(100).describe('Part of the file name, e.g. "resume" or ".pdf"'),
      folder: z.string().max(500).default('~').describe('Where to look, e.g. "~/Documents"'),
      kind: z.enum(['file', 'folder', 'any']).default('any'),
    }),
    risk: 'safe',
    async run({ name, folder, kind }, ctx) {
      const dir = resolveHomePath(folder);
      const pattern = `*${name.replace(/[/\\]/g, '')}*`;
      const typeArgs = kind === 'file' ? ['-type', 'f'] : kind === 'folder' ? ['-type', 'd'] : [];
      const r = await ctx.exec.run(
        'find',
        [dir, '-mindepth', '1', '-maxdepth', '7', '(', '-name', '.*', '-o', '-name', 'node_modules', '-o', '-name', '__pycache__', ')', '-prune', '-o', ...typeArgs, '-iname', pattern, '-print'],
        { timeoutMs: 20_000, allowFail: true, maxOutput: 200_000 },
      );
      const hits = r.stdout.split('\n').filter(Boolean);
      if (!hits.length) return `Nothing named like "${name}" in ${dir}.`;
      const home = homedir();
      const shown = hits.slice(0, 30).map((h) => h.replace(home, '~'));
      return `${hits.length} match${hits.length === 1 ? '' : 'es'}${hits.length > 30 ? ' (showing 30)' : ''}:\n${shown.join('\n')}`;
    },
  }),

  defineTool({
    name: 'list_directory',
    group,
    description: 'List the contents of a folder in the home directory.',
    input: z.object({ folder: z.string().max(500).default('~'), show_hidden: z.boolean().default(false) }),
    risk: 'safe',
    async run({ folder, show_hidden }) {
      const dir = resolveHomePath(folder);
      if (!statSync(dir).isDirectory()) throw new ToolError(`${folder} is a file, not a folder.`);
      const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => show_hidden || !e.name.startsWith('.'));
      if (!entries.length) return `${folder} is empty.`;
      const lines = entries
        .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
        .slice(0, 100)
        .map((e) => {
          if (e.isDirectory()) return `${e.name}/`;
          try {
            return `${e.name} (${human(statSync(join(dir, e.name)).size)})`;
          } catch {
            return e.name;
          }
        });
      return `${entries.length} items${entries.length > 100 ? ' (showing 100)' : ''}:\n${lines.join('\n')}`;
    },
  }),

  defineTool({
    name: 'read_text_file',
    group,
    description: 'Read a text file from the home folder (first ~20,000 characters).',
    input: z.object({ path: z.string().min(1).max(500) }),
    risk: 'safe',
    async run({ path }) {
      const file = resolveHomePath(path);
      const st = statSync(file);
      if (!st.isFile()) throw new ToolError(`${path} is not a file.`);
      if (st.size > 5 * 1024 * 1024) throw new ToolError(`${path} is ${human(st.size)}, too large to read.`);
      const buf = readFileSync(file);
      if (buf.subarray(0, 8000).includes(0)) throw new ToolError(`${basename(file)} is a binary file, not text.`);
      const text = buf.toString('utf8');
      return text.length > 20_000 ? `${text.slice(0, 20_000)}\n…(truncated, ${text.length} characters total)` : text || '(empty file)';
    },
  }),

  defineTool({
    name: 'open_path',
    group,
    description: 'Open a file or folder from the home directory with its default app (PDF viewer, file manager, etc.).',
    input: z.object({ path: z.string().min(1).max(500) }),
    risk: 'safe',
    async run({ path }, ctx) {
      const p = resolveHomePath(path);
      await ctx.exec.launch('xdg-open', [p]);
      return `Opened ${p.replace(homedir(), '~')}.`;
    },
  }),

  defineTool({
    name: 'write_text_file',
    group,
    description: 'Create, overwrite or append to a text file in the home folder (e.g. save notes). Always asks the user first.',
    input: z.object({
      path: z.string().min(1).max(500),
      content: z.string().max(200_000),
      mode: z.enum(['create', 'overwrite', 'append']).default('create'),
    }),
    risk: 'confirm',
    describe: (i) => `${i.mode === 'append' ? 'append to' : i.mode === 'overwrite' ? 'overwrite' : 'create'} the file ${i.path} (${i.content.length} characters)`,
    async run({ path, content, mode }) {
      const file = resolveHomePath(path, homedir(), false);
      const exists = existsSync(file);
      if (mode === 'create' && exists) throw new ToolError(`${path} already exists. Use overwrite or append.`);
      if (exists && !statSync(file).isFile()) throw new ToolError(`${path} is not a regular file.`);
      mkdirSync(dirname(file), { recursive: true });
      if (mode === 'append') appendFileSync(file, content.endsWith('\n') ? content : `${content}\n`);
      else writeFileSync(file, content);
      return `${mode === 'append' ? 'Appended to' : 'Wrote'} ${file.replace(homedir(), '~')}.`;
    },
  }),
];
