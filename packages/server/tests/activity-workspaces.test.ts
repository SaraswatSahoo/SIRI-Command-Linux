/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db.js';
import { ActivitySampler, ActivityStore, describeSample, formatDuration } from '../src/services/activity.js';
import { activityTools } from '../src/tools/activity.js';
import { workspaceTools } from '../src/tools/workspaces.js';
import { findProjects } from '../src/tools/coding.js';
import { RoutineStore } from '../src/services/routines.js';
import { ToolRegistry } from '../src/tools/registry.js';
import { testConfig } from '../src/config.js';
import { FakeExec } from './helpers.js';

const noProject = () => null;

describe('activity journal', () => {
  it('logs friendly app names and websites, and never private windows', () => {
    expect(describeSample({ class: 'google-chrome', title: 'lofi beats to study to - YouTube - Google Chrome' }, noProject)).toEqual({ app: 'Chrome', detail: 'YouTube', project: null });
    expect(describeSample({ class: 'firefox', title: 'Pull request #42 · caliiber/caliiber-website — Mozilla Firefox' }, () => 'caliiber-website')).toMatchObject({
      app: 'Firefox',
      project: 'caliiber-website',
    });
    expect(describeSample({ class: 'code', title: 'app.ts - SIRI-Command-Linux - Visual Studio Code' }, noProject)!.app).toBe('VS Code');
    expect(describeSample({ class: 'google-chrome', title: 'New Incognito Tab - Google Chrome' }, noProject)).toBeNull();
    expect(describeSample({ class: 'org.keepassxc.KeePassXC', title: 'Passwords.kdbx' }, noProject)).toBeNull();
  });

  it('merges consecutive samples into spans and sums time per app', async () => {
    const db = openDatabase(':memory:');
    const store = new ActivityStore(db);
    let win = { address: '0x1', class: 'code', title: 'index.ts - jarvis', workspace: { id: 1 }, pid: 1 };
    const exec = new FakeExec().on('hyprctl', () => JSON.stringify(win));
    let away = false;
    const sampler = new ActivitySampler(exec, store, () => away, (t) => (t.includes('jarvis') ? 'jarvis' : null), () => null, 30_000);
    const t0 = new Date();
    t0.setHours(10, 0, 0, 0);
    if (t0.getTime() > Date.now()) t0.setDate(t0.getDate() - 1);
    for (let i = 0; i < 20; i++) await sampler.tick(new Date(t0.getTime() + i * 30_000)); // 10 min of VS Code
    win = { ...win, class: 'google-chrome', title: 'Video - YouTube - Google Chrome' };
    for (let i = 20; i < 30; i++) await sampler.tick(new Date(t0.getTime() + i * 30_000)); // 5 min YouTube
    away = true;
    expect(await sampler.tick(new Date(t0.getTime() + 31 * 30_000))).toBeNull();
    const spans = store.between(new Date(t0.getTime() - 1), new Date(t0.getTime() + 3600_000));
    expect(spans.map((s) => [s.app, s.detail, s.project])).toEqual([
      ['VS Code', 'index.ts - jarvis', 'jarvis'],
      ['Chrome', 'YouTube', null],
    ]);
    expect(formatDuration(95 * 60_000)).toBe('1 h 35 min');
  });

  it('answers "what did I work on" and "how long on YouTube" from the journal', async () => {
    const db = openDatabase(':memory:');
    const store = new ActivityStore(db);
    const at = (min: number) => new Date(Date.now() - min * 60_000);
    // 40 min VS Code on project jarvis, then 20 min YouTube
    for (let m = 70; m >= 30; m -= 0.5) store.record({ app: 'VS Code', detail: 'x.ts', project: 'jarvis' }, at(m), 75_000);
    for (let m = 25; m >= 5; m -= 0.5) store.record({ app: 'Chrome', detail: 'YouTube', project: null }, at(m), 75_000);
    const exec = new FakeExec();
    const reg = new ToolRegistry(activityTools as any, { config: testConfig(), exec });
    const ctx = { exec, activity: store } as any;
    const now = new Date();
    if (now.getHours() < 2) return; // the spans would cross midnight; "today" would cut them
    const byApp = await reg.execute('activity_summary', { range: 'today', by: 'app' }, ctx);
    expect(byApp.output.text).toMatch(/- VS Code: 4\d min/);
    expect(byApp.output.text).toMatch(/- Chrome: 2\d min/);
    expect(byApp.output.text).toContain('Top sites: YouTube');
    const byProject = await reg.execute('activity_summary', { range: 'today', by: 'project' }, ctx);
    expect(byProject.output.text).toMatch(/- jarvis: 4\d min/);
    const yt = await reg.execute('time_on', { name: 'youtube' }, ctx);
    expect(yt.output.text).toMatch(/^2\d min on youtube today/);
    expect((await reg.execute('activity_summary', {}, { exec } as any)).ok).toBe(false);
  });
});

describe('workspace setups', () => {
  function setup(withCompose: boolean) {
    const home = mkdtempSync(join(tmpdir(), 'jarvis-ws-'));
    const repo = join(home, 'code', 'shop-api');
    mkdirSync(join(repo, '.git'), { recursive: true });
    if (withCompose) writeFileSync(join(repo, 'compose.yaml'), 'services: {}');
    const exec = new FakeExec()
      .on('find', () => `${repo}/.git\n`)
      .on('git', () => '1700000000')
      .on('hyprctl', (a) => (a[1] === 'clients' ? JSON.stringify([{ address: '0x1', class: 'kitty', title: 'zsh', workspace: { id: 1 } }, { address: '0x2', class: 'code', title: 'x', workspace: { id: 2 } }]) : 'ok'));
    const db = openDatabase(':memory:');
    const routines = new RoutineStore(db);
    const ran: Array<[string, any]> = [];
    const ctx = {
      exec,
      routines,
      config: testConfig(),
      runTool: async (name: string, input: any) => {
        ran.push([name, input]);
        return { tool: name, input, ok: true, summary: 'ok', durationMs: 1, text: 'ok' };
      },
    } as any;
    const reg = new ToolRegistry(workspaceTools as any, { config: testConfig(), exec });
    return { reg, ctx, ran, repo, exec, ready: () => findProjects({ exec }, true) };
  }

  it('opens editor and docker compose on the first empty workspace', async () => {
    const s = setup(true);
    await s.ready();
    const r = await s.reg.execute('setup_workspace', { project: 'shop api' }, s.ctx);
    expect(r.ok).toBe(true);
    expect(r.output.text).toContain('on workspace 3');
    expect(s.exec.commands().some((c) => /dispatch .*workspace.*3/.test(c))).toBe(true);
    expect(s.ran).toEqual([
      ['open_in_editor', { path: s.repo }],
      ['run_command', { command: 'docker compose up -d', folder: s.repo }],
    ]);
  });

  it('remembers a saved setup with tabs and commands', async () => {
    const s = setup(false);
    await s.ready();
    await s.reg.execute('save_workspace_setup', { project: 'shop-api', workspace: 5, urls: ['https://localhost:3000/'], commands: ['npm run dev'] }, s.ctx);
    expect(s.ctx.routines.findByName('set up shop-api')!.triggers).toContain('work on shop-api');
    const r = await s.reg.execute('setup_workspace', { project: 'shop-api' }, s.ctx);
    expect(r.output.text).toContain('on workspace 5');
    expect(s.ran.map(([n]) => n)).toEqual(['open_in_editor', 'open_terminal', 'run_command', 'open_url']);
  });

  it('asks before closing a whole workspace', () => {
    const s = setup(false);
    expect(s.reg.riskOf('close_workspace', { workspace: 2 }, { routines: s.ctx.routines } as any)).toBe('confirm');
  });
});
