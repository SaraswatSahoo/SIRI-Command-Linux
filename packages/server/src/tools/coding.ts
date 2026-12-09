import { z } from 'zod';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { findTerminal, runInTerminal } from '../desktop/terminal.js';
import { findClaudeBinary } from '../agent/claude-code.js';

const group = 'Coding';

/** Folders never worth scanning for projects. */
const SKIP = ['node_modules', '.cache', '.local', '.cargo', '.rustup', '.npm', '.oh-my-zsh', '.venv', 'venv', '.config', '.mozilla'];

export interface Project {
  name: string;
  path: string;
  /** Last commit/modification time, for tie-breaking. */
  mtimeMs: number;
}

let cache: { at: number; projects: Project[] } | null = null;

/** Git repositories under the home folder (depth 4), cached for 10 minutes. */
export async function findProjects(ctx: Pick<ToolContext, 'exec'>, fresh = false): Promise<Project[]> {
  if (!fresh && cache && Date.now() - cache.at < 10 * 60_000) return cache.projects;
  const home = homedir();
  const prune = SKIP.flatMap((n, i) => (i ? ['-o', '-name', n] : ['-name', n]));
  const r = await ctx.exec.run('find', [home, '-maxdepth', '4', '(', ...prune, ')', '-prune', '-o', '-type', 'd', '-name', '.git', '-print', '-prune'], {
    timeoutMs: 30_000,
    allowFail: true,
    maxOutput: 200_000,
  });
  const projects = r.stdout
    .split('\n')
    .filter((p) => p.endsWith('/.git'))
    .map((p) => p.slice(0, -5))
    .filter((p) => p !== home)
    .map((path) => {
      let mtimeMs = 0;
      try {
        mtimeMs = statSync(`${path}/.git`).mtimeMs;
      } catch {
        /* ignore */
      }
      return { name: basename(path), path, mtimeMs };
    });
  cache = { at: Date.now(), projects };
  return projects;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Best project for a spoken name ("caliiber", "the hiring backend", "siri command"). */
export function matchProject(query: string, projects: Project[]): Project[] {
  const q = norm(query.replace(/\b(the|my|project|repo|folder|app)\b/gi, ''));
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !['the', 'my', 'project', 'repo', 'folder', 'app'].includes(w));
  const home = homedir();
  return projects
    .map((p) => {
      const name = norm(p.name);
      const rel = norm(p.path.replace(home, ''));
      let score = 0;
      if (name === q) score = 100;
      else if (name.startsWith(q) || q.startsWith(name)) score = 80;
      else if (name.includes(q)) score = 70;
      else if (rel.includes(q)) score = 60;
      else if (words.length && words.every((w) => rel.includes(norm(w)) || rel.includes(norm(w).replace(/end$/, 'ened')))) score = 50;
      // Prefer real projects over copies in "out"/"tmp" folders, then the most recently used.
      if (score && /\/(out|tmp|old|backup)\//i.test(p.path)) score -= 15;
      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.p.mtimeMs - a.p.mtimeMs)
    .map((x) => x.p);
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export const codingTools = [
  defineTool({
    name: 'start_coding_session',
    group,
    description:
      'Hand a coding task to Claude Code in a new terminal window, inside the right project, so the user can watch it work and step in. ' +
      'Use this whenever the user wants code written, fixed, explained, reviewed, refactored, tested or a project set up; do not try to edit code yourself. ' +
      'project: the spoken name ("caliiber", "hiring backend", "siri command"); if unsure call list_projects. ' +
      'task: a clear instruction for Claude Code in the user\'s words plus any context you know. ' +
      'mode: "normal" (default; uses the user\'s own Claude Code settings) or "careful" (Claude Code asks before every edit and command; ' +
      'use when the user wants to approve each change or the task is risky).',
    input: z.object({
      project: z.string().min(1).max(200),
      task: z.string().max(4000).default(''),
      mode: z.enum(['normal', 'careful']).default('normal'),
    }),
    risk: 'safe',
    async run({ project, task, mode }, ctx) {
      const claude = findClaudeBinary(ctx.config.CLAUDE_CODE_PATH);
      if (!claude) throw new ToolError('Claude Code is not installed (claude not found).');
      const terminal = findTerminal(ctx.exec, ctx.config.TERMINAL_APP);
      if (!terminal) throw new ToolError('No terminal app found to open Claude Code in.');
      let path: string;
      if (project.startsWith('/') || project.startsWith('~')) {
        path = project.replace(/^~/, homedir());
        try {
          if (!statSync(path).isDirectory()) throw new Error();
        } catch {
          throw new ToolError(`There's no folder at ${project}.`);
        }
      } else {
        const [best, ...others] = matchProject(project, await findProjects(ctx));
        if (!best) {
          const names = (await findProjects(ctx)).map((p) => p.name);
          throw new ToolError(`No project matches "${project}". Projects: ${names.join(', ')}.`);
        }
        path = best.path;
        void others;
      }
      const args = [shellQuote(claude)];
      if (mode === 'careful') args.push('--permission-mode', 'default');
      if (task.trim()) args.push(shellQuote(task.trim()));
      await runInTerminal(ctx.exec, {
        command: args.join(' '),
        cwd: path,
        waitMs: 0,
        terminal,
        title: `Claude Code: ${basename(path)}`,
      });
      const where = path.replace(homedir(), '~');
      return `Opened Claude Code in ${where} (${mode === 'careful' ? 'asking before every change' : 'with your usual Claude Code settings'})${task.trim() ? ' with the task' : ''}. The user can watch and talk to it in that window.`;
    },
  }),

  defineTool({
    name: 'list_projects',
    group,
    description: 'List the code projects (git repositories) in the home folder.',
    input: z.object({ refresh: z.boolean().default(false) }),
    risk: 'safe',
    async run({ refresh }, ctx) {
      const home = homedir();
      const projects = (await findProjects(ctx, refresh)).sort((a, b) => b.mtimeMs - a.mtimeMs);
      if (!projects.length) return 'No git projects found in the home folder.';
      return projects.map((p) => `- ${p.name}: ${p.path.replace(home, '~')}`).join('\n');
    },
  }),
];
