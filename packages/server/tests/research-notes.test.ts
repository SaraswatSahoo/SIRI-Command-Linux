/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { researchTools, slugify, tldrOf } from '../src/tools/research.js';
import { notesTools, recordingFlag, recordingNow, setRecorder } from '../src/tools/notes.js';
import { claudeTaskArgs, setClaudeTaskRunner, type ClaudeTask } from '../src/agent/claude-task.js';
import { ToolRegistry } from '../src/tools/registry.js';
import { testConfig } from '../src/config.js';
import { FakeExec } from './helpers.js';

const REPORT = '# Laptops under 60k\n\n**TL;DR:** The Lenovo IdeaPad Slim 5 is the best value. Battery life matters most.\n\n## Findings\nStuff.\n\n## Sources\n1. https://example.com';

class FakeJobs {
  tracked: Array<{ title: string; done: Promise<{ ok: boolean | null; output: string }> }> = [];
  track(title: string, done: Promise<{ ok: boolean | null; output: string }>) {
    this.tracked.push({ title, done });
    return {} as any;
  }
}

afterEach(() => {
  setClaudeTaskRunner(null);
  setRecorder(null);
});

describe('background research', () => {
  it('runs Claude Code with only web tools and no MCP, and refuses everything else', () => {
    const args = claudeTaskArgs({ prompt: 'x', systemPrompt: 's', tools: ['WebSearch', 'WebFetch'], cwd: '/tmp', timeoutMs: 1 }, 'sonnet');
    expect(args).toEqual(expect.arrayContaining(['--restricted', '--strict-mcp-config', '--permission-mode', 'dontAsk']));
    expect(args[args.indexOf('--tools') + 1]).toBe('WebSearch,WebFetch');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('WebSearch,WebFetch');
    const none = claudeTaskArgs({ prompt: 'x', systemPrompt: 's', tools: [], cwd: '/tmp', timeoutMs: 1 });
    expect(none[none.indexOf('--tools') + 1]).toBe('');
    expect(none).not.toContain('--allowedTools');
  });

  it('starts in the background, saves the report and tracks the job', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jarvis-research-'));
    const tasks: ClaudeTask[] = [];
    setClaudeTaskRunner(async (t) => {
      tasks.push(t);
      return { ok: true, text: REPORT };
    });
    const jobs = new FakeJobs();
    const ctx = { exec: new FakeExec(), config: testConfig({ RESEARCH_DIR: dir }), jobs } as any;
    const reg = new ToolRegistry(researchTools as any, { config: ctx.config, exec: ctx.exec });
    const r = await reg.execute('research', { topic: 'best laptop under 60k for coding' }, ctx);
    expect(r.output.text).toMatch(/^Started researching/);
    expect(jobs.tracked[0]!.title).toBe('Your research on best laptop under 60k for coding');
    const result = await jobs.tracked[0]!.done;
    expect(result.ok).toBe(true);
    expect(result.output).toContain('TL;DR: The Lenovo IdeaPad Slim 5 is the best value.');
    expect(tasks[0]!.tools).toEqual(['WebSearch', 'WebFetch']);
    const files = readdirSync(dir);
    expect(files[0]).toMatch(/^\d{4}-\d\d-\d\d-best-laptop-under-60k-for-coding\.md$/);
    const read = await reg.execute('read_research', { query: 'laptop' }, ctx);
    expect(read.output.text).toContain('TL;DR: The Lenovo IdeaPad Slim 5');
    expect(slugify('C++ vs. Rust?')).toBe('c-vs-rust');
    expect(tldrOf('# T\n\nFirst para here.\n\nMore')).toBe('First para here.');
  });

  it('reports a failed research run', async () => {
    setClaudeTaskRunner(async () => ({ ok: false, text: '', failure: 'limit' }));
    const jobs = new FakeJobs();
    const ctx = { exec: new FakeExec(), config: testConfig({ RESEARCH_DIR: mkdtempSync(join(tmpdir(), 'jarvis-r-')) }), jobs } as any;
    const reg = new ToolRegistry(researchTools as any, { config: ctx.config, exec: ctx.exec });
    await reg.execute('research', { topic: 'anything at all' }, ctx);
    expect(await jobs.tracked[0]!.done).toEqual({ ok: false, output: 'Research stopped (limit).' });
  });
});

describe('lecture notes', () => {
  it('records, transcribes and writes notes in the background', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jarvis-notes-'));
    let stopped = false;
    setRecorder((wav) => {
      writeFileSync(wav, Buffer.alloc(64_000)); // ~2 s of audio
      return { stop: async () => void (stopped = true) };
    });
    const tasks: ClaudeTask[] = [];
    setClaudeTaskRunner(async (t) => {
      tasks.push(t);
      return { ok: true, text: '# OS lecture\n**Summary:** Paging.' };
    });
    const exec = new FakeExec().on('pw-record', () => '').on('ffmpeg', () => '');
    exec.handlers.set(join(process.cwd(), '..', '..', 'packages', 'voice', '.venv', 'bin', 'python'), () => '');
    const run = exec.run.bind(exec);
    exec.run = async (cmd, args, opts) => {
      if (cmd.endsWith('/python')) writeFileSync(args[2]!, '[00:00] Today we cover paging.\n');
      return run(cmd, args, opts);
    };
    const jobs = new FakeJobs();
    const ctx = { exec, config: testConfig({ NOTES_DIR: dir }), jobs } as any;
    const reg = new ToolRegistry(notesTools as any, { config: ctx.config, exec });
    expect((await reg.execute('start_recording', { title: 'OS lecture' }, ctx)).output.text).toMatch(/^Recording "OS lecture"/);
    expect(recordingNow()).toBe('OS lecture');
    expect(existsSync(recordingFlag())).toBe(true);
    expect((await reg.execute('start_recording', { title: 'again' }, ctx)).output.text).toMatch(/^Already recording/);
    const stop = await reg.execute('stop_recording', {}, ctx);
    expect(stop.output.text).toMatch(/^Stopped after/);
    expect(stopped).toBe(true);
    expect(existsSync(recordingFlag())).toBe(false);
    const result = await jobs.tracked[0]!.done;
    expect(result).toMatchObject({ ok: true });
    expect(tasks[0]!.prompt).toContain('Today we cover paging.');
    expect(tasks[0]!.tools).toEqual([]);
    const notes = readdirSync(dir).find((f) => f.endsWith('.notes.md'))!;
    expect(readFileSync(join(dir, notes), 'utf8')).toContain('Paging.');
    expect(exec.commands().some((c) => c.startsWith('ffmpeg'))).toBe(true);
    expect((await reg.execute('stop_recording', {}, ctx)).ok).toBe(false);
  });
});
