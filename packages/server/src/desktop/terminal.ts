import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Exec } from './exec.js';

/** Terminals we know how to start with a command, in order of preference. */
const TERMINALS: Record<string, (title: string, script: string) => string[]> = {
  kitty: (t, s) => ['--title', t, '--', 'bash', s],
  ghostty: (t, s) => [`--title=${t}`, '-e', 'bash', s],
  alacritty: (t, s) => ['--title', t, '-e', 'bash', s],
  foot: (t, s) => ['--title', t, 'bash', s],
  wezterm: (_t, s) => ['start', '--', 'bash', s],
  konsole: (_t, s) => ['-e', 'bash', s],
  'gnome-terminal': (t, s) => ['--title', t, '--', 'bash', s],
  kgx: (_t, s) => ['-e', 'bash', s],
  xterm: (t, s) => ['-T', t, '-e', 'bash', s],
};

/** The user's terminal: TERMINAL_APP / $TERMINAL if we know it, else the first one installed. */
export function findTerminal(exec: Exec, preferred = ''): string | null {
  for (const name of [preferred, process.env.TERMINAL ?? ''].map((n) => n.trim().split('/').pop() ?? '')) {
    if (name && TERMINALS[name] && exec.has(name)) return name;
  }
  return Object.keys(TERMINALS).find((t) => exec.has(t)) ?? null;
}

export interface TerminalRun {
  /** null while the command is still running when we stopped waiting. */
  code: number | null;
  output: string;
  terminal: string;
  /** The run folder; still there while the command runs (see followRun). */
  dir: string;
}

function readStatus(dir: string): number | null {
  const statusFile = join(dir, 'status');
  if (!existsSync(statusFile)) return null;
  const parsed = Number.parseInt(readFileSync(statusFile, 'utf8').trim(), 10);
  return Number.isNaN(parsed) ? 1 : parsed;
}

function readOutput(dir: string): string {
  const logFile = join(dir, 'output.log');
  return existsSync(logFile) ? cleanTerminalLog(readFileSync(logFile, 'utf8')) : '';
}

/**
 * Keeps watching a command that was still running when runInTerminal stopped waiting.
 * Resolves when it exits (code null if it was still running after maxMs, or its window was closed).
 */
export async function followRun(dir: string, maxMs = 12 * 3600_000, pollMs = 2000): Promise<{ code: number | null; output: string }> {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline && existsSync(dir)) {
    const code = readStatus(dir);
    if (code !== null) {
      const output = readOutput(dir);
      rmSync(dir, { recursive: true, force: true });
      return { code, output };
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return { code: null, output: existsSync(dir) ? readOutput(dir) : '' };
}

function runsDir(): string {
  const base = process.env.XDG_RUNTIME_DIR && existsSync(process.env.XDG_RUNTIME_DIR) ? process.env.XDG_RUNTIME_DIR : tmpdir();
  return base;
}

/** Removes run folders left by commands that outlived their wait (older than a day). */
function cleanOld(base: string): void {
  try {
    for (const name of readdirSync(base)) {
      if (!name.startsWith('jarvis-run-')) continue;
      const p = join(base, name);
      if (Date.now() - statSync(p).mtimeMs > 24 * 3600_000) rmSync(p, { recursive: true, force: true });
    }
  } catch {
    /* best effort */
  }
}

/** Strips terminal escape codes and carriage-return redraws from a `script` log. */
export function cleanTerminalLog(raw: string): string {
  return raw
    .replace(/^Script started[^\n]*\n/, '')
    .replace(/\n?Script done[^\n]*\n?$/, '')
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '') // OSC (titles, links)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '') // CSI (colours, cursor)
    .replace(/\x1b[()][A-Z0-9]|\x1b[=>78]/g, '')
    .split('\n')
    .map((line) => {
      const parts = line.replace(/\r$/, '').split('\r'); // progress bars redraw with \r: keep the last state
      return parts[parts.length - 1] ?? '';
    })
    .join('\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    .trim();
}

/**
 * Opens a new terminal window that runs `command` where the user can watch it (and type into it,
 * e.g. a sudo password). Waits up to `waitMs` for it to finish and returns what it printed.
 * The window stays open afterwards with a shell in the same folder.
 */
export async function runInTerminal(
  exec: Exec,
  opts: { command: string; cwd: string; waitMs: number; terminal: string; title: string },
): Promise<TerminalRun> {
  const base = runsDir();
  cleanOld(base);
  const dir = mkdtempSync(join(base, 'jarvis-run-'));
  chmodSync(dir, 0o700);
  const cmdFile = join(dir, 'command.sh');
  const logFile = join(dir, 'output.log');
  const statusFile = join(dir, 'status');
  const wrapper = join(dir, 'run.sh');
  writeFileSync(cmdFile, `${opts.command}\n`, { mode: 0o600 });
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  writeFileSync(
    wrapper,
    [
      '#!/usr/bin/env bash',
      `cd ${q(opts.cwd)} || exit 1`,
      `printf '\\e[1;36m● JARVIS is running:\\e[0m\\n'`,
      `sed 's/^/  /' ${q(cmdFile)}`,
      `printf '\\n'`,
      // script(1) gives the command a real terminal (colours, progress bars, password prompts) and logs it.
      `script -q -e -f -c ${q(`bash ${cmdFile}`)} ${q(logFile)}`,
      'code=$?',
      `echo "$code" > ${q(statusFile)}`,
      `if [ "$code" -eq 0 ]; then printf '\\n\\e[1;32m✔ Finished.\\e[0m '; else printf '\\n\\e[1;31m✘ Exited with code %s.\\e[0m ' "$code"; fi`,
      `printf '\\e[2mThis window stays open; type exit to close it.\\e[0m\\n\\n'`,
      'exec "${SHELL:-bash}" -i',
      '',
    ].join('\n'),
    { mode: 0o700 },
  );

  const args = TERMINALS[opts.terminal]!(opts.title, wrapper);
  await exec.launch(opts.terminal, args, { cwd: opts.cwd });

  const deadline = Date.now() + opts.waitMs;
  let code: number | null = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    code = readStatus(dir);
    if (code !== null) break;
  }
  const output = readOutput(dir);
  // Finished: the terminal's shell no longer needs these files (bash has already read run.sh).
  if (code !== null) rmSync(dir, { recursive: true, force: true });
  return { code, output, terminal: opts.terminal, dir };
}
