/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DiskMonitor, DockerMonitor, ServiceMonitor } from '../src/services/monitors.js';
import { JobRunner } from '../src/services/jobs.js';
import { followRun } from '../src/desktop/terminal.js';
import { ToolRegistry, ALL_TOOLS } from '../src/tools/registry.js';
import { testConfig } from '../src/config.js';
import { human } from '../src/tools/care.js';
import { FakeExec } from './helpers.js';

class FakeNotifier {
  sent: Array<{ text: string; urgency: string }> = [];
  async notify(text: string, _kind: string, urgency = 'normal') {
    this.sent.push({ text, urgency });
  }
}

describe('watchers', () => {
  it('warns once per disk threshold and re-arms after space is freed', async () => {
    const n = new FakeNotifier();
    let used = 80;
    const m = new DiskMonitor(n as any, () => ({ usedPercent: used, freeBytes: (100 - used) * 1e9 }), ['/', '/home']);
    expect(await m.check()).toBeNull();
    used = 86;
    expect(await m.check()).toMatch(/86 percent full, with 13 gigabytes left/);
    expect(await m.check()).toBeNull(); // not again
    used = 96;
    await m.check();
    expect(n.sent.at(-1)!.urgency).toBe('critical');
    used = 70;
    await m.check();
    used = 87;
    expect(await m.check()).toMatch(/87 percent/);
    expect(n.sent).toHaveLength(3); // /home on the same partition is not announced twice
  });

  it('announces newly failed services but not ones that were already failed at start', async () => {
    const n = new FakeNotifier();
    let user = 'swaync.service loaded failed failed Swaync\n';
    const exec = new FakeExec().on('systemctl', (a) => (a[0] === '--user' ? user : ''));
    const m = new ServiceMonitor(n as any, exec);
    expect(await m.check()).toBeNull();
    user += 'syncthing.service loaded failed failed Syncthing\n';
    expect(await m.check()).toBe('Heads up, the syncthing service just failed.');
    expect(await m.check()).toBeNull();
  });

  it('reports crashed containers, not ones you stopped', () => {
    const m = new DockerMonitor(new FakeNotifier() as any);
    const ev = (Action: string, name: string, exitCode?: string) => ({ Action, Actor: { Attributes: { name, ...(exitCode ? { exitCode } : {}) } } });
    expect(m.handle(ev('die', 'api', '1'))).toBe('The api container just crashed with exit code 1.');
    expect(m.handle(ev('die', 'web', '0'))).toBeNull();
    m.handle(ev('kill', 'db'), 1000);
    expect(m.handle(ev('die', 'db', '137'), 3000)).toBeNull();
  });

  it('follows a terminal command to the end and announces the result', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jarvis-run-test-'));
    const n = new FakeNotifier();
    const jobs = new JobRunner(new FakeExec(), n as any);
    const done = followRun(dir, 5000, 20).then((f) => ({ ok: f.code === null ? null : f.code === 0, output: f.output }));
    jobs.track('The make build command', done);
    expect(jobs.list()[0]!.status).toBe('running');
    writeFileSync(join(dir, 'output.log'), 'compiling\nerror: missing semicolon\n');
    writeFileSync(join(dir, 'status'), '2\n');
    await done;
    await new Promise((r) => setTimeout(r, 10));
    expect(n.sent[0]!.text).toBe('The make build command failed. error: missing semicolon');
    expect(existsSync(dir)).toBe(false);
  });
});

describe('system care tools', () => {
  it('cleans docker only with approval, caches without', () => {
    const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig({ CONFIRM_LEVEL: 'minimal' }), exec: new FakeExec() });
    const rc = { routines: { findByName: () => null } } as any;
    expect(reg.riskOf('clean_up', { targets: ['user_caches', 'journal'] }, rc)).toBe('safe');
    expect(reg.riskOf('clean_up', { targets: ['user_caches', 'docker'] }, rc)).toBe('confirm');
    expect(reg.riskOf('clean_up', { targets: ['old_node_modules'] }, rc)).toBe('confirm');
  });

  it('formats sizes', () => {
    expect(human(512)).toBe('512 B');
    expect(human(3.4 * 1024 ** 3)).toBe('3.4 GB');
    expect(human(42 * 1024 ** 2)).toBe('42 MB');
  });
});
