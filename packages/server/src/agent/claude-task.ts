import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import type { AppConfig } from '../config.js';
import { claudeCodeEnv, findClaudeBinary, parseClaudeOutput, type RunResult } from './claude-code.js';

/** A one-off Claude Code job on the subscription (research, summaries), separate from the conversation. */
export interface ClaudeTask {
  prompt: string;
  systemPrompt: string;
  /** Built-in tools it may use, e.g. ['WebSearch', 'WebFetch']; [] for none. */
  tools: string[];
  cwd: string;
  timeoutMs: number;
  effort?: 'low' | 'medium' | 'high';
}

export type ClaudeTaskRunner = (task: ClaudeTask, config: AppConfig) => Promise<RunResult>;

export function claudeTaskArgs(task: ClaudeTask, model?: string): string[] {
  const tools = task.tools.join(',');
  const args = [
    '-p',
    '--output-format',
    'json',
    '--restricted',
    '--tools',
    tools,
    '--strict-mcp-config',
    '--permission-mode',
    'dontAsk',
    '--system-prompt',
    task.systemPrompt,
    '--effort',
    task.effort ?? 'medium',
  ];
  if (tools) args.push('--allowedTools', tools);
  if (model) args.push('--model', model);
  return args;
}

const systemRunner: ClaudeTaskRunner = (task, config) => {
  const binary = findClaudeBinary(config.CLAUDE_CODE_PATH);
  if (!binary) return Promise.resolve({ ok: false, text: 'Claude Code is not installed.', failure: 'missing' });
  mkdirSync(task.cwd, { recursive: true });
  return new Promise<RunResult>((resolve) => {
    const child = spawn(binary, claudeTaskArgs(task, config.CLAUDE_CODE_MODEL || undefined), {
      cwd: task.cwd,
      env: claudeCodeEnv(process.env, 60_000, binary),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, task.timeoutMs);
    child.stdout.on('data', (d: Buffer) => {
      if (stdout.length < 4_000_000) stdout += d.toString();
    });
    child.stderr.on('data', (d: Buffer) => {
      if (stderr.length < 100_000) stderr += d.toString();
    });
    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve({ ok: false, text: err.message, failure: err.code === 'ENOENT' ? 'missing' : 'crash' });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(timedOut ? { ok: false, text: 'It took too long.', failure: 'timeout' } : parseClaudeOutput(stdout, stderr, code));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(task.prompt);
  });
};

let runner: ClaudeTaskRunner = systemRunner;

/** Tests swap in a fake. */
export function setClaudeTaskRunner(r: ClaudeTaskRunner | null): void {
  runner = r ?? systemRunner;
}

export function runClaudeTask(task: ClaudeTask, config: AppConfig): Promise<RunResult> {
  return runner(task, config);
}
