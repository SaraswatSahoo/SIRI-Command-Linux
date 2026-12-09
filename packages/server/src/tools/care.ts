import { z } from 'zod';
import { existsSync, rmSync, statSync, statfsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { findTerminal, runInTerminal } from '../desktop/terminal.js';

const group = 'System care';

export function human(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** Caches that are safe to delete: programs rebuild them as needed. */
export const USER_CACHES = [
  '.cache/thumbnails',
  '.cache/yay',
  '.cache/paru',
  '.cache/pip',
  '.cache/go-build',
  '.cache/mozilla/firefox',
  '.cache/google-chrome',
  '.cache/chromium',
  '.cache/electron',
  '.cache/typescript',
  '.cache/node-gyp',
  '.cache/ms-playwright-go',
  '.npm/_cacache',
];

async function sizeOf(ctx: ToolContext, paths: string[], timeoutMs = 60_000): Promise<Map<string, number>> {
  const existing = paths.filter((p) => existsSync(p));
  const out = new Map<string, number>();
  if (!existing.length) return out;
  const r = await ctx.exec.run('du', ['-sxb', '--', ...existing], { timeoutMs, allowFail: true, maxOutput: 200_000 });
  for (const line of r.stdout.split('\n')) {
    const m = /^(\d+)\s+(.+)$/.exec(line.trim());
    if (m) out.set(m[2]!, Number(m[1]));
  }
  return out;
}

/** node_modules folders not touched for `days` days (not nested inside another node_modules). */
async function oldNodeModules(ctx: ToolContext, days = 30): Promise<string[]> {
  const r = await ctx.exec.run(
    'find',
    [homedir(), '-xdev', '-maxdepth', '6', '(', '-name', '.*', '-o', '-name', 'node_modules', ')', '-prune', '-type', 'd', '-name', 'node_modules', '-mtime', `+${days}`, '-print'],
    { timeoutMs: 60_000, allowFail: true, maxOutput: 100_000 },
  );
  return r.stdout.split('\n').filter((p) => p.endsWith('/node_modules')).slice(0, 200);
}

const TARGETS = ['user_caches', 'package_cache', 'journal', 'docker', 'old_node_modules'] as const;

export const careTools = [
  defineTool({
    name: 'disk_report',
    group,
    description:
      'See what is using disk space: free space, the biggest folders in home, and reclaimable space (app caches, package cache, ' +
      'system logs, Docker, old node_modules). Use before suggesting a clean-up.',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const home = homedir();
      const lines: string[] = [];
      const devices = new Set<number>();
      for (const mount of ['/', '/home']) {
        try {
          const dev = statSync(mount).dev;
          if (devices.has(dev)) continue; // same partition
          devices.add(dev);
          const s = statfsSync(mount);
          const total = s.blocks * s.bsize;
          const free = s.bavail * s.bsize;
          lines.push(`${mount}: ${human(free)} free of ${human(total)} (${Math.round(((total - free) / total) * 100)}% used)`);
        } catch {
          /* not a separate mount */
        }
      }
      const [top, caches, pkg, nm] = await Promise.all([
        ctx.exec.run('du', ['-xb', '-d1', home], { timeoutMs: 90_000, allowFail: true, maxOutput: 200_000 }),
        sizeOf(ctx, USER_CACHES.map((c) => join(home, c))),
        sizeOf(ctx, ['/var/cache/pacman/pkg'], 20_000),
        oldNodeModules(ctx),
      ]);
      const biggest = top.stdout
        .split('\n')
        .map((l) => /^(\d+)\s+(.+)$/.exec(l.trim()))
        .filter((m): m is RegExpExecArray => !!m && m[2] !== home)
        .map((m) => ({ path: m[2]!.replace(home, '~'), bytes: Number(m[1]) }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 12);
      lines.push('', 'Biggest folders in home:', ...biggest.map((b) => `- ${b.path}: ${human(b.bytes)}`));

      const reclaim: string[] = [];
      const cacheTotal = [...caches.values()].reduce((a, b) => a + b, 0);
      if (cacheTotal) reclaim.push(`- user_caches (app and download caches): ${human(cacheTotal)}`);
      const pkgBytes = pkg.get('/var/cache/pacman/pkg') ?? 0;
      if (pkgBytes > 50 * 1024 ** 2) reclaim.push(`- package_cache (old pacman packages): ${human(pkgBytes)}`);
      const journal = await ctx.exec.run('journalctl', ['--disk-usage'], { timeoutMs: 10_000, allowFail: true });
      const jm = /take up ([\d.]+[KMGT]?)/i.exec(journal.stdout + journal.stderr);
      if (jm) reclaim.push(`- journal (system logs): ${jm[1]}B`);
      if (ctx.exec.has('docker')) {
        const d = await ctx.exec.run('docker', ['system', 'df', '--format', '{{.Type}}: {{.Reclaimable}}'], { timeoutMs: 20_000, allowFail: true });
        const parts = d.stdout
          .trim()
          .split('\n')
          .filter((l) => l && !/volume/i.test(l)); // volumes hold data and are never pruned
        if (d.code === 0 && parts.length) reclaim.push(`- docker (unused images, stopped containers, build cache): ${parts.join('; ')}`);
      }
      if (nm.length) {
        const sizes = await sizeOf(ctx, nm, 90_000);
        const total = [...sizes.values()].reduce((a, b) => a + b, 0);
        reclaim.push(`- old_node_modules (${nm.length} projects untouched for 30+ days, reinstallable): ${human(total)}`);
      }
      lines.push('', 'Could be cleaned (clean_up targets):', ...(reclaim.length ? reclaim : ['- nothing significant']));
      return lines.join('\n');
    },
  }),

  defineTool({
    name: 'clean_up',
    group,
    description:
      'Free disk space. Targets: user_caches (app caches; rebuilt automatically), package_cache (keeps the 2 newest versions; needs ' +
      'the password in a terminal window), journal (shrinks system logs to 200 MB; password in a terminal), docker (removes stopped ' +
      'containers, unused images and build cache; volumes are kept), old_node_modules (node_modules untouched for 30+ days; reinstall with npm/pnpm install).',
    input: z.object({ targets: z.array(z.enum(TARGETS)).min(1) }),
    risk: (i) => (i.targets.some((t) => t === 'docker' || t === 'old_node_modules') ? 'confirm' : 'safe'),
    describe: (i) => `clean up ${i.targets.map((t) => t.replace(/_/g, ' ')).join(', ')}`,
    async run({ targets }, ctx) {
      const home = homedir();
      const done: string[] = [];
      const sudoSteps: string[] = [];
      for (const t of new Set(targets)) {
        if (t === 'user_caches') {
          const paths = USER_CACHES.map((c) => join(home, c));
          const sizes = await sizeOf(ctx, paths);
          let freed = 0;
          for (const p of paths) {
            if (!existsSync(p)) continue;
            rmSync(p, { recursive: true, force: true });
            freed += sizes.get(p) ?? 0;
          }
          if (ctx.exec.has('uv')) await ctx.exec.run('uv', ['cache', 'prune'], { timeoutMs: 60_000, allowFail: true });
          done.push(`Cleared app caches (${human(freed)}).`);
        } else if (t === 'package_cache') {
          sudoSteps.push(ctx.exec.has('paccache') ? 'sudo paccache -rk2 && sudo paccache -ruk0' : 'sudo pacman -Sc --noconfirm');
        } else if (t === 'journal') {
          sudoSteps.push('sudo journalctl --vacuum-size=200M');
        } else if (t === 'docker') {
          if (!ctx.exec.has('docker')) throw new ToolError('Docker is not installed.');
          const r = await ctx.exec.run('docker', ['system', 'prune', '-f'], { timeoutMs: 300_000, allowFail: true });
          const m = /Total reclaimed space:\s*(.+)/.exec(r.stdout);
          done.push(r.code === 0 ? `Docker cleaned${m ? ` (${m[1]!.trim()} reclaimed)` : ''}.` : `Docker clean-up failed: ${r.stderr.trim().slice(0, 200)}`);
        } else if (t === 'old_node_modules') {
          const dirs = await oldNodeModules(ctx);
          const sizes = await sizeOf(ctx, dirs, 90_000);
          let freed = 0;
          for (const d of dirs) {
            if (!d.startsWith(`${home}/`) || !d.endsWith('/node_modules')) continue;
            rmSync(d, { recursive: true, force: true });
            freed += sizes.get(d) ?? 0;
          }
          done.push(`Removed node_modules from ${dirs.length} old projects (${human(freed)}).`);
        }
      }
      if (sudoSteps.length) {
        const terminal = findTerminal(ctx.exec, ctx.config.TERMINAL_APP);
        if (!terminal) throw new ToolError(`These need your password in a terminal: ${sudoSteps.join('; ')}`);
        const r = await runInTerminal(ctx.exec, { command: sudoSteps.join(' && '), cwd: home, waitMs: 180_000, terminal, title: 'JARVIS: clean-up' });
        done.push(
          r.code === null
            ? 'The system clean-up is waiting in a terminal window (it needs your password).'
            : r.code === 0
              ? 'Cleaned the package cache and/or system logs.'
              : `System clean-up stopped with code ${r.code}.`,
        );
      }
      return done.join(' ');
    },
  }),
];
