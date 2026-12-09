import { z } from 'zod';
import { homedir } from 'node:os';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { resolveHomePath } from './files.js';
import { findTerminal, followRun, runInTerminal } from '../desktop/terminal.js';

// Arch package names start with a letter/digit; a leading '-' would be read as a flag.
const PKG_NAME = /^[a-z0-9@_+][a-z0-9@._+-]{0,99}$/;

function cap(s: string, n = 6000): string {
  return s.length > n ? `${s.slice(0, n)}\n…(output truncated)` : s;
}

async function hasPasswordlessSudo(ctx: ToolContext): Promise<boolean> {
  // Harmless probe: succeeds only if sudo will run pacman without asking for a password.
  const r = await ctx.exec.run('sudo', ['-n', '/usr/bin/pacman', '-V'], { timeoutMs: 5000, allowFail: true });
  return r.code === 0;
}

const SUDO_HELP =
  'Installing needs administrator rights, and I cannot type your password. ' +
  'Run "bash scripts/setup-sudoers.sh" once to let me use pacman without a password, or install it yourself in a terminal.';

async function repoHas(ctx: ToolContext, pkg: string): Promise<boolean> {
  return (await ctx.exec.run('pacman', ['-Si', pkg], { timeoutMs: 15_000, allowFail: true })).code === 0;
}

async function aurHas(ctx: ToolContext, pkg: string): Promise<boolean> {
  if (!ctx.exec.has('yay')) return false;
  return (await ctx.exec.run('yay', ['-Si', '--aur', pkg], { timeoutMs: 30_000, allowFail: true })).code === 0;
}

function parsePacmanSearch(out: string, limit: number): string[] {
  const lines = out.split('\n');
  const results: string[] = [];
  for (let i = 0; i < lines.length && results.length < limit; i++) {
    const head = lines[i]!;
    if (!head || head.startsWith(' ')) continue;
    const desc = lines[i + 1]?.startsWith(' ') ? lines[i + 1]!.trim() : '';
    results.push(`${head.replace(/\s+\(.*?\)/, '')} - ${desc}`);
  }
  return results;
}

export const shellTools = [
  defineTool({
    name: 'run_command',
    group: 'Shell',
    description:
      'Run a shell command (bash) in the home folder or a given folder and get its output. Use for things no other tool covers ' +
      '(disk usage of a folder, checking a service, converting a file, building or running a project…). ' +
      'The command opens in a new terminal window so the user can watch it and interact with it (e.g. type a sudo password); ' +
      'you get its output when it finishes, or what it printed so far if it is still running after timeout_seconds ' +
      '(long-running things like servers or watchers keep running in that window).',
    input: z.object({
      command: z.string().min(1).max(2000),
      folder: z.string().max(500).default('~'),
      timeout_seconds: z.number().int().min(1).max(600).default(120),
    }),
    risk: 'confirm',
    describe: (i) => `${commandPurpose(i.command)}: ${i.command}`,
    async run({ command, folder, timeout_seconds }, ctx) {
      const cwd = resolveHomePath(folder);
      const terminal = ctx.config.COMMAND_WINDOW === 'terminal' ? findTerminal(ctx.exec, ctx.config.TERMINAL_APP) : null;
      if (terminal) {
        const r = await runInTerminal(ctx.exec, {
          command,
          cwd,
          waitMs: timeout_seconds * 1000,
          terminal,
          title: `JARVIS: ${command.split('\n')[0]!.slice(0, 60)}`,
        });
        const out = cap(r.output, 8000) || '(no output)';
        if (r.code === null) {
          const label = commandLabel(command);
          ctx.jobs.track(label, followRun(r.dir).then((f) => ({ ok: f.code === null ? null : f.code === 0, output: f.output })));
          return `Started in a new ${terminal} window and still running after ${timeout_seconds}s (it keeps running there; the user can see it, and will be told when it finishes). Output so far:\n${out}`;
        }
        return `Ran in a new ${terminal} window (left open for the user). Exit code ${r.code}.\nOutput:\n${out}`;
      }
      if (/^\s*sudo\b/.test(command)) throw new ToolError('I won\'t run sudo commands in the background; they need your password in a terminal.');
      const r = await ctx.exec.run('bash', ['-c', command], { cwd, timeoutMs: timeout_seconds * 1000, allowFail: true, maxOutput: 50_000 });
      const out = [r.stdout && `stdout:\n${cap(r.stdout)}`, r.stderr && `stderr:\n${cap(r.stderr, 3000)}`].filter(Boolean).join('\n');
      return `Exit code ${r.code}.\n${out || '(no output)'}`;
    },
  }),
];

export const packageTools = [
  defineTool({
    name: 'search_packages',
    group: 'Packages',
    description: 'Search Arch Linux packages (official repos, and the AUR if include_aur). Shows which are installed.',
    input: z.object({ query: z.string().min(2).max(100), include_aur: z.boolean().default(true) }),
    risk: 'safe',
    async run({ query, include_aur }, ctx) {
      const terms = query.split(/\s+/).filter((t) => /^[\w@.+-]+$/.test(t));
      if (!terms.length) throw new ToolError('Search with simple words, e.g. "video editor" or "obs".');
      const repo = await ctx.exec.run('pacman', ['-Ss', ...terms], { timeoutMs: 20_000, allowFail: true, maxOutput: 100_000 });
      const sections = [`Official repos:\n${parsePacmanSearch(repo.stdout, 10).join('\n') || '(none)'}`];
      if (include_aur && ctx.exec.has('yay')) {
        const aur = await ctx.exec.run('yay', ['-Ss', '--aur', ...terms], { timeoutMs: 40_000, allowFail: true, maxOutput: 200_000 });
        sections.push(`AUR (community, unvetted):\n${parsePacmanSearch(aur.stdout, 8).join('\n') || '(none)'}`);
      }
      return sections.join('\n\n');
    },
  }),

  defineTool({
    name: 'install_package',
    group: 'Packages',
    description:
      'Install an Arch package by exact name (from search_packages). Prefers the official repos; falls back to the AUR. ' +
      'Runs in the background and notifies the user when done.',
    input: z.object({ name: z.string().regex(PKG_NAME, 'Use the exact lowercase package name.'), source: z.enum(['auto', 'repo', 'aur']).default('auto') }),
    risk: 'confirm',
    describe: (i) => `install the package "${i.name}"${i.source === 'aur' ? ' from the AUR (community-maintained, not vetted)' : ''}`,
    async run({ name, source }, ctx) {
      const installed = await ctx.exec.run('pacman', ['-Q', name], { timeoutMs: 5000, allowFail: true });
      if (installed.code === 0) return `${installed.stdout} is already installed.`;
      let from: 'repo' | 'aur' | null = null;
      if (source !== 'aur' && (await repoHas(ctx, name))) from = 'repo';
      else if (source !== 'repo' && (await aurHas(ctx, name))) from = 'aur';
      if (!from) throw new ToolError(`No package named "${name}" ${source === 'repo' ? 'in the official repos' : source === 'aur' ? 'in the AUR' : 'in the repos or the AUR'}. Try search_packages.`);
      if (!(await hasPasswordlessSudo(ctx))) throw new ToolError(SUDO_HELP);
      const job =
        from === 'repo'
          ? ctx.jobs.start(`Installing ${name}`, 'sudo', ['-n', 'pacman', '-S', '--needed', '--noconfirm', '--', name], { timeoutMs: 30 * 60_000, onSuccess: () => ctx.apps.invalidate() })
          : ctx.jobs.start(
              `Installing ${name} from the AUR`,
              'yay',
              ['-S', '--needed', '--noconfirm', '--sudoflags', '-n', '--answerdiff', 'None', '--answerclean', 'None', '--answeredit', 'None', '--removemake', '--', name],
              { timeoutMs: 60 * 60_000, onSuccess: () => ctx.apps.invalidate() },
            );
      return `Started installing ${name} from the ${from === 'repo' ? 'official repos' : 'AUR'} (job ${job.id}). I'll let you know when it finishes.`;
    },
  }),

  defineTool({
    name: 'remove_package',
    group: 'Packages',
    description: 'Uninstall a package (and its unneeded dependencies).',
    input: z.object({ name: z.string().regex(PKG_NAME) }),
    risk: 'confirm',
    describe: (i) => `uninstall the package "${i.name}"`,
    async run({ name }, ctx) {
      const installed = await ctx.exec.run('pacman', ['-Q', name], { timeoutMs: 5000, allowFail: true });
      if (installed.code !== 0) throw new ToolError(`"${name}" is not installed.`);
      if (!(await hasPasswordlessSudo(ctx))) throw new ToolError(SUDO_HELP);
      const job = ctx.jobs.start(`Removing ${name}`, 'sudo', ['-n', 'pacman', '-Rns', '--noconfirm', '--', name], { timeoutMs: 10 * 60_000, onSuccess: () => ctx.apps.invalidate() });
      return `Started removing ${name} (job ${job.id}).`;
    },
  }),

  defineTool({
    name: 'check_updates',
    group: 'Packages',
    description: 'See how many system package updates are available (official repos and AUR).',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const repo = ctx.exec.has('checkupdates')
        ? await ctx.exec.run('checkupdates', [], { timeoutMs: 60_000, allowFail: true, maxOutput: 200_000 })
        : await ctx.exec.run('pacman', ['-Qu'], { timeoutMs: 20_000, allowFail: true, maxOutput: 200_000 });
      const repoList = repo.stdout.split('\n').filter(Boolean);
      let aurList: string[] = [];
      if (ctx.exec.has('yay')) {
        const aur = await ctx.exec.run('yay', ['-Qua'], { timeoutMs: 60_000, allowFail: true, maxOutput: 200_000 });
        aurList = aur.stdout.split('\n').filter(Boolean);
      }
      if (!repoList.length && !aurList.length) return 'Everything is up to date.';
      const sample = [...repoList, ...aurList].slice(0, 15).join('\n');
      return `${repoList.length} repo update(s) and ${aurList.length} AUR update(s) available:\n${sample}`;
    },
  }),

  defineTool({
    name: 'update_system',
    group: 'Packages',
    description: 'Run a full system upgrade (pacman -Syu, plus AUR packages via yay if aur=true) in the background.',
    input: z.object({ aur: z.boolean().default(false) }),
    risk: 'confirm',
    describe: (i) => `run a full system update${i.aur ? ' including AUR packages' : ''}`,
    async run({ aur }, ctx) {
      if (!(await hasPasswordlessSudo(ctx))) throw new ToolError(SUDO_HELP);
      const job = aur && ctx.exec.has('yay')
        ? ctx.jobs.start('System update (with AUR)', 'yay', ['-Syu', '--noconfirm', '--sudoflags', '-n', '--answerdiff', 'None', '--answerclean', 'None', '--answeredit', 'None'], { timeoutMs: 120 * 60_000 })
        : ctx.jobs.start('System update', 'sudo', ['-n', 'pacman', '-Syu', '--noconfirm'], { timeoutMs: 90 * 60_000 });
      return `Started the system update (job ${job.id}). I'll tell you when it's done. A reboot may be needed after a kernel update.`;
    },
  }),

  defineTool({
    name: 'list_jobs',
    group: 'Packages',
    description: 'Status of background jobs (installs, updates) started recently.',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const jobs = ctx.jobs.list();
      if (!jobs.length) return 'No background jobs.';
      return jobs.map((j) => `${j.id} ${j.title}: ${j.status}${j.status === 'failed' ? ` (${j.output.split('\n').pop()})` : ''}`).join('\n');
    },
  }),
];

export const devTools = [
  defineTool({
    name: 'git_status',
    group: 'Developer',
    description: 'Show git status (branch, changed files, last commit) of a repository folder.',
    input: z.object({ repo: z.string().min(1).max(500).describe('Repository folder, e.g. "~/projects/app"') }),
    risk: 'safe',
    async run({ repo }, ctx) {
      const dir = resolveHomePath(repo);
      const [status, last] = await Promise.all([
        ctx.exec.run('git', ['-C', dir, 'status', '--short', '--branch'], { timeoutMs: 15_000 }),
        ctx.exec.run('git', ['-C', dir, 'log', '-1', '--format=%h %s (%cr)'], { timeoutMs: 15_000, allowFail: true }),
      ]);
      return `${cap(status.stdout, 3000)}\nLast commit: ${last.stdout || 'none'}`;
    },
  }),

  defineTool({
    name: 'git_pull',
    group: 'Developer',
    description: 'Fast-forward pull the latest changes for a repository (never creates merge commits).',
    input: z.object({ repo: z.string().min(1).max(500) }),
    risk: 'safe',
    async run({ repo }, ctx) {
      const dir = resolveHomePath(repo);
      const r = await ctx.exec.run('git', ['-C', dir, 'pull', '--ff-only'], { timeoutMs: 90_000, allowFail: true });
      if (r.code !== 0) throw new ToolError(`git pull failed: ${(r.stderr || r.stdout).split('\n').slice(-2).join(' ')}`);
      return cap(r.stdout || 'Already up to date.', 2000);
    },
  }),

  defineTool({
    name: 'open_in_editor',
    group: 'Developer',
    description: 'Open a file or project folder in VS Code (or another editor by name).',
    input: z.object({ path: z.string().min(1).max(500), editor: z.string().max(60).default('code') }),
    risk: 'safe',
    async run({ path, editor }, ctx) {
      const p = resolveHomePath(path);
      const { app } = await ctx.apps.resolve(editor);
      if (!app) throw new ToolError(`Editor "${editor}" is not installed.`);
      await ctx.apps.launch(app, [p]);
      return `Opened ${p.replace(homedir(), '~')} in ${app.name}.`;
    },
  }),

  defineTool({
    name: 'open_terminal',
    group: 'Developer',
    description: 'Open a terminal window, optionally in a specific folder.',
    input: z.object({ folder: z.string().max(500).default('~') }),
    risk: 'safe',
    async run({ folder }, ctx) {
      const dir = resolveHomePath(folder);
      if (ctx.exec.has('kitty')) {
        if (ctx.exec.has('uwsm')) await ctx.exec.run('uwsm', ['app', '-t', 'service', '-S', 'both', '--', 'kitty', '--directory', dir], { timeoutMs: 15_000 });
        else await ctx.exec.launch('kitty', ['--directory', dir]);
      } else {
        const { app } = await ctx.apps.resolve('terminal');
        if (!app) throw new ToolError('No terminal emulator found.');
        await ctx.apps.launch(app);
      }
      return `Opened a terminal in ${dir.replace(homedir(), '~')}.`;
    },
  }),

  defineTool({
    name: 'docker_list',
    group: 'Developer',
    description: 'List Docker containers with their state.',
    input: z.object({ all: z.boolean().default(true) }),
    risk: 'safe',
    async run({ all }, ctx) {
      const r = await ctx.exec.run('docker', ['ps', ...(all ? ['-a'] : []), '--format', '{{.Names}}|{{.Image}}|{{.Status}}'], { timeoutMs: 15_000, allowFail: true });
      if (r.code !== 0) throw new ToolError(/permission denied|connect to the Docker daemon/i.test(r.stderr) ? 'Docker is not running or I don\'t have permission to use it (add yourself to the docker group).' : `docker failed: ${r.stderr}`);
      const rows = r.stdout.split('\n').filter(Boolean);
      return rows.length ? rows.map((l) => l.split('|').join(' | ')).join('\n') : 'No containers.';
    },
  }),

  defineTool({
    name: 'docker_control',
    group: 'Developer',
    description: 'Start, stop or restart a Docker container, or show its recent logs.',
    input: z.object({ container: z.string().regex(/^[\w.-]{1,128}$/), action: z.enum(['start', 'stop', 'restart', 'logs']) }),
    risk: (i) => (i.action === 'stop' || i.action === 'restart' ? 'confirm' : 'safe'),
    describe: (i) => `${i.action} the Docker container "${i.container}"`,
    async run({ container, action }, ctx) {
      const args = action === 'logs' ? ['logs', '--tail', '40', container] : [action, container];
      const r = await ctx.exec.run('docker', args, { timeoutMs: 60_000, allowFail: true });
      if (r.code !== 0) throw new ToolError(`docker ${action} failed: ${r.stderr.split('\n')[0]}`);
      return action === 'logs' ? cap(`${r.stdout}\n${r.stderr}`.trim() || '(no logs)', 4000) : `Container ${container}: ${action} done.`;
    },
  }),
];

/** What a shell command does, in a few spoken words (for approval questions). */
export function commandPurpose(command: string): string {
  const c = command.trim();
  const rules: Array<[RegExp, string]> = [
    [/(^|[\s;&|])(sudo|doas|pkexec)\b/, 'run something as administrator'],
    [/(^|[\s;&|])(rm|rmdir|shred|truncate)\b|-delete\b/, 'delete files'],
    [/(^|[\s;&|])(dd|mkfs(\.\w+)?|wipefs|fdisk|parted|sfdisk)\b/, 'change a disk'],
    [/(^|[\s;&|])(kill|killall|pkill)\b/, 'stop running programs'],
    [/(^|[\s;&|])(shutdown|reboot|poweroff|halt|loginctl)\b/, 'end your session or power off'],
    [/(^|[\s;&|])systemctl\b/, 'change a system service'],
    [/(^|[\s;&|])(pacman|yay|paru)\b/, 'change installed packages'],
    [/(^|[\s;&|])git\b/, 'change a git repository'],
    [/(^|[\s;&|])docker\b/, 'remove Docker data'],
    [/(^|[\s;&|])(chmod|chown|chattr)\b/, 'change file permissions'],
    [/(^|[\s;&|])mv\b/, 'move or rename files'],
    [/(curl|wget)[^|]*\|/, 'run a script from the internet'],
    [/>(?!&)/, 'overwrite a file'],
  ];
  for (const [re, purpose] of rules) if (re.test(c)) return `run a command that would ${purpose}`;
  return 'run a terminal command';
}

/** A short spoken name for a command, for "… finished" announcements. */
export function commandLabel(command: string): string {
  const first = command.trim().split('\n')[0]!.replace(/\s+/g, ' ').replace(/^(cd\s+\S+\s*(&&|;)\s*)+/, '');
  const words = first.split(' ').filter((w) => !/^(sudo|cd|&&|;)$/.test(w) && !w.startsWith('-'));
  const short = words.slice(0, 3).join(' ').slice(0, 40);
  return `The ${short || 'command'} command`;
}
