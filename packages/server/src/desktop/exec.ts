import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { userInfo } from 'node:os';

export class CommandError extends Error {
  constructor(
    message: string,
    readonly code: number | null = null,
    readonly stderr = '',
  ) {
    super(message);
    this.name = 'CommandError';
  }
}

export class MissingCommandError extends CommandError {
  constructor(readonly command: string) {
    super(`"${command}" is not installed on this system.`);
    this.name = 'MissingCommandError';
  }
}

export interface RunOptions {
  timeoutMs?: number;
  input?: string;
  cwd?: string;
  /** Don't throw on a non-zero exit code. */
  allowFail?: boolean;
  /** Bytes of stdout/stderr to keep (each). */
  maxOutput?: number;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

/** Everything that touches the real machine goes through this, so tests can swap it out. */
export interface Exec {
  run(cmd: string, args: string[], opts?: RunOptions): Promise<RunResult>;
  /** Start a GUI/background program and don't wait for it. Resolves once it has started. */
  launch(cmd: string, args: string[], opts?: { cwd?: string }): Promise<void>;
  /** True if an executable with this name is on PATH. */
  has(cmd: string): boolean;
}

/**
 * Environment for child processes. The server may run as a systemd user service
 * that started before (or survived) a Hyprland login, so session variables are
 * re-discovered from the runtime directory on every call instead of trusted blindly.
 */
export function sessionEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  let uid: number;
  try {
    uid = userInfo().uid;
  } catch {
    uid = 1000;
  }
  const runtime = env.XDG_RUNTIME_DIR && existsSync(env.XDG_RUNTIME_DIR) ? env.XDG_RUNTIME_DIR : `/run/user/${uid}`;
  env.XDG_RUNTIME_DIR = runtime;

  if (!env.WAYLAND_DISPLAY || !existsSync(join(runtime, env.WAYLAND_DISPLAY))) {
    const sock = newestEntry(runtime, (n) => /^wayland-\d+$/.test(n));
    if (sock) env.WAYLAND_DISPLAY = sock;
  }

  const hyprDir = join(runtime, 'hypr');
  const sig = env.HYPRLAND_INSTANCE_SIGNATURE;
  if (!sig || !existsSync(join(hyprDir, sig, '.socket.sock'))) {
    const found = newestEntry(hyprDir, (n) => existsSync(join(hyprDir, n, '.socket.sock')));
    if (found) env.HYPRLAND_INSTANCE_SIGNATURE = found;
  }

  // ydotoold (mouse clicks) listens in the runtime dir when started as a user service.
  if (!env.YDOTOOL_SOCKET && existsSync(join(runtime, '.ydotool_socket'))) env.YDOTOOL_SOCKET = join(runtime, '.ydotool_socket');

  if (!env.DBUS_SESSION_BUS_ADDRESS && existsSync(join(runtime, 'bus'))) {
    env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${join(runtime, 'bus')}`;
  }
  return env;
}

function newestEntry(dir: string, accept: (name: string) => boolean): string | undefined {
  try {
    return readdirSync(dir)
      .filter(accept)
      .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)[0]?.name;
  } catch {
    return undefined;
  }
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}\n…[truncated ${s.length - max} bytes]` : s;
}

export class SystemExec implements Exec {
  private readonly hasCache = new Map<string, boolean>();

  run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
    const { timeoutMs = 15_000, input, cwd, allowFail = false, maxOutput = 1_000_000 } = opts;
    return new Promise((resolvePromise, reject) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      const child = spawn(cmd, args, { cwd, env: sessionEnv(), stdio: ['pipe', 'pipe', 'pipe'] });

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 2000).unref();
        reject(new CommandError(`"${cmd}" timed out after ${Math.round(timeoutMs / 1000)}s.`));
      }, timeoutMs);

      child.stdout.on('data', (d: Buffer) => {
        if (stdout.length < maxOutput * 2) stdout += d.toString();
      });
      child.stderr.on('data', (d: Buffer) => {
        if (stderr.length < maxOutput * 2) stderr += d.toString();
      });
      child.on('error', (err: NodeJS.ErrnoException) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err.code === 'ENOENT' ? new MissingCommandError(cmd) : new CommandError(err.message));
      });
      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const result = { stdout: truncate(stdout, maxOutput).trim(), stderr: truncate(stderr, maxOutput).trim(), code };
        if (code !== 0 && !allowFail) {
          const detail = result.stderr || result.stdout || `exit code ${code}`;
          reject(new CommandError(`${cmd} failed: ${detail.split('\n').slice(-3).join(' ')}`, code, result.stderr));
        } else {
          resolvePromise(result);
        }
      });

      child.stdin.on('error', () => {
        /* program closed stdin early; ignore */
      });
      if (input !== undefined) child.stdin.end(input);
      else child.stdin.end();
    });
  }

  launch(cmd: string, args: string[], opts: { cwd?: string } = {}): Promise<void> {
    return new Promise((resolvePromise, reject) => {
      const child = spawn(cmd, args, { cwd: opts.cwd, env: sessionEnv(), detached: true, stdio: 'ignore' });
      child.once('error', (err: NodeJS.ErrnoException) => {
        reject(err.code === 'ENOENT' ? new MissingCommandError(cmd) : new CommandError(err.message));
      });
      child.once('spawn', () => {
        child.unref();
        resolvePromise();
      });
    });
  }

  has(cmd: string): boolean {
    const cached = this.hasCache.get(cmd);
    if (cached !== undefined) return cached;
    const dirs = (process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin').split(':');
    const found = dirs.some((d) => {
      try {
        return statSync(join(d, cmd)).isFile();
      } catch {
        return false;
      }
    });
    this.hasCache.set(cmd, found);
    return found;
  }
}
