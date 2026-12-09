import { randomUUID } from 'node:crypto';
import type { Exec } from '../desktop/exec.js';
import type { Notifier } from './notifier.js';
import { createLogger } from '../logger.js';

const log = createLogger('jobs');

export interface Job {
  id: string;
  title: string;
  status: 'running' | 'succeeded' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  output: string;
}

/**
 * Long-running work (package installs, system updates) runs in the background so a
 * Siri request doesn't time out. The user is notified when it finishes.
 */
export class JobRunner {
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly exec: Exec,
    private readonly notifier: Notifier,
  ) {}

  start(title: string, cmd: string, args: string[], opts: { timeoutMs: number; cwd?: string; onSuccess?: () => void }): Job {
    const running = [...this.jobs.values()].find((j) => j.status === 'running' && j.title === title);
    if (running) return running;
    const job: Job = { id: randomUUID().slice(0, 8), title, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, output: '' };
    this.jobs.set(job.id, job);
    log.info({ id: job.id, title, cmd, args }, 'Job started');
    void this.exec
      .run(cmd, args, { timeoutMs: opts.timeoutMs, cwd: opts.cwd, maxOutput: 20_000 })
      .then(
        (r) => {
          job.status = 'succeeded';
          job.output = (r.stdout || r.stderr).slice(-2000);
          opts.onSuccess?.();
        },
        (err: Error) => {
          job.status = 'failed';
          job.output = err.message.slice(-2000);
        },
      )
      .finally(() => {
        job.finishedAt = new Date().toISOString();
        log.info({ id: job.id, status: job.status }, 'Job finished');
        const text = job.status === 'succeeded' ? `Done: ${title}.` : `${title} failed. ${lastLine(job.output)}`;
        void this.notifier.notify(text, 'job', job.status === 'failed' ? 'critical' : 'normal');
        this.prune();
      });
    return job;
  }

  /**
   * Tracks work that is already running elsewhere (e.g. a command in a terminal window) and
   * announces when it finishes.
   */
  track(title: string, done: Promise<{ ok: boolean | null; output: string }>): Job {
    const job: Job = { id: randomUUID().slice(0, 8), title, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, output: '' };
    this.jobs.set(job.id, job);
    void done
      .then(
        (r) => {
          if (r.ok === null) {
            this.jobs.delete(job.id); // lost track of it (window closed or ran too long): stay quiet
            return;
          }
          job.status = r.ok ? 'succeeded' : 'failed';
          job.output = r.output.slice(-2000);
          job.finishedAt = new Date().toISOString();
          const text = r.ok ? `${title} finished.` : `${title} failed. ${lastLine(job.output)}`;
          void this.notifier.notify(text, 'job', r.ok ? 'normal' : 'critical');
        },
        () => this.jobs.delete(job.id),
      )
      .finally(() => this.prune());
    return job;
  }

  list(): Job[] {
    return [...this.jobs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  private prune(): void {
    const finished = this.list().filter((j) => j.status !== 'running');
    for (const j of finished.slice(20)) this.jobs.delete(j.id);
  }
}

function lastLine(s: string): string {
  return s.trim().split('\n').pop()?.slice(0, 200) ?? '';
}
