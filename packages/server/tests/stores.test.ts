import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db.js';
import { MemoryStore } from '../src/services/memory.js';
import { ReminderService } from '../src/services/reminders.js';
import { RoutineStore, PRESET_ROUTINES } from '../src/services/routines.js';
import { Notifier } from '../src/services/notifier.js';
import { BatteryMonitor } from '../src/services/monitors.js';
import { EventBus } from '../src/events.js';
import { ToolRegistry, ALL_TOOLS } from '../src/tools/registry.js';
import { testConfig } from '../src/config.js';
import { parseWhen } from '../src/tools/assistant.js';
import { FakeExec } from './helpers.js';
import type { Announcement } from '@siri-command/shared';

function notifier() {
  const exec = new FakeExec();
  const events = new EventBus();
  const heard: Announcement[] = [];
  events.on('assistant:announce', (a) => heard.push(a));
  return { exec, events, heard, notifier: new Notifier(exec, events, 'JARVIS') };
}

describe('memory store', () => {
  it('adds, dedupes, searches, updates and forgets', () => {
    const m = new MemoryStore(openDatabase(':memory:'));
    const a = m.add('User prefers lofi music while coding', 'preference');
    expect(a.duplicate).toBe(false);
    expect(m.add('user prefers lofi music while coding').duplicate).toBe(true);
    m.add("User's sister is called Priya", 'person');
    m.add('Main project is SIRI Command', 'project');
    expect(m.count()).toBe(3);
    expect(m.search('music').map((x) => x.id)).toEqual([a.memory.id]);
    expect(m.search('sister')[0]?.content).toContain('Priya');
    // FTS special characters must not crash the query.
    expect(() => m.search('"lofi" OR (coding* -')).not.toThrow();
    expect(m.update(a.memory.id, 'User prefers jazz while coding')?.content).toContain('jazz');
    expect(m.search('jazz')).toHaveLength(1);
    expect(m.search('lofi')).toHaveLength(0);
    expect(m.remove(a.memory.id)).toBe(true);
    expect(m.remove(a.memory.id)).toBe(false);
    expect(m.count()).toBe(2);
  });

  it('gives relevant + recent memories once there are many', () => {
    const m = new MemoryStore(openDatabase(':memory:'));
    for (let i = 0; i < 60; i++) m.add(`Filler fact number ${i} about nothing`);
    m.add('User is allergic to peanuts', 'fact');
    const ctx = m.contextFor('can I eat peanuts');
    expect(ctx.length).toBeLessThanOrEqual(20);
    expect(ctx.some((x) => x.content.includes('peanuts'))).toBe(true);
  });
});

describe('reminders', () => {
  it('fires due reminders exactly once and labels late ones', async () => {
    const n = notifier();
    const r = new ReminderService(openDatabase(':memory:'), n.notifier);
    const now = new Date('2026-12-07T18:00:00Z');
    r.create('stretch', new Date('2026-12-07T17:59:30Z'));
    r.create('call mom', new Date('2026-12-07T17:00:00Z'));
    const future = r.create('sleep', new Date('2026-12-07T23:00:00Z'));
    const cancelled = r.create('nothing', new Date('2026-12-07T17:30:00Z'));
    expect(r.cancel(cancelled.id)).toBe(true);
    const fired = await r.tick(now);
    expect(fired.map((f) => f.message).sort()).toEqual(['call mom', 'stretch']);
    expect(n.heard.map((h) => h.text)).toEqual(['Reminder (from 60 minutes ago): call mom', 'Reminder: stretch']);
    expect(n.exec.commands().filter((c) => c.startsWith('notify-send'))).toHaveLength(2);
    expect(await r.tick(now)).toEqual([]);
    expect(r.upcoming().map((u) => u.id)).toEqual([future.id]);
    expect(r.cancel(future.id)).toBe(true);
    expect(r.cancel(future.id)).toBe(false);
  });

  it('parses ISO times and rejects nonsense', () => {
    expect(parseWhen('2026-12-07T18:30').getHours()).toBe(18);
    expect(() => parseWhen('tomorrowish')).toThrow(/not a time/);
  });
});

describe('routines', () => {
  it('seeds presets once and supports CRUD by name', () => {
    const db = openDatabase(':memory:');
    const r = new RoutineStore(db);
    r.seedPresets();
    r.seedPresets();
    expect(r.list()).toHaveLength(PRESET_ROUTINES.length);
    const deleted = r.findByName('Focus Mode')!;
    expect(r.remove(deleted.id)).toBe(true);
    r.seedPresets(); // deleted presets stay deleted
    expect(r.findByName('focus mode')).toBeUndefined();
    const saved = r.save({ name: 'Morning', description: 'x', triggers: [], steps: [{ tool: 'set_volume', input: { level: 30 } }] });
    const replaced = r.save({ name: 'morning', description: 'y', triggers: [], steps: [{ tool: 'set_volume', input: { level: 20 } }] });
    expect(replaced.id).toBe(saved.id);
    expect(r.get(saved.id)?.description).toBe('y');
  });

  it('every preset step is a valid call of a real tool', () => {
    const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig(), exec: new FakeExec() });
    for (const p of PRESET_ROUTINES) for (const s of p.steps) expect(reg.validate(s.tool, s.input), `${p.name}: ${s.tool}`).toEqual(expect.objectContaining({ ok: true }));
  });
});

describe('tool registry', () => {
  const routines = new RoutineStore(openDatabase(':memory:'));
  routines.seedPresets();
  const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig(), exec: new FakeExec() });
  const rc = { routines };

  it('hides Home Assistant tools unless configured', () => {
    expect(reg.names()).not.toContain('ha_call_service');
    const withHa = new ToolRegistry(ALL_TOOLS, { config: testConfig({ HASS_URL: 'http://ha:8123', HASS_TOKEN: 't' }), exec: new FakeExec() });
    expect(withHa.names()).toContain('ha_call_service');
  });

  it('assigns risk correctly', () => {
    expect(reg.riskOf('power_action', { action: 'lock' }, rc)).toBe('safe');
    expect(reg.riskOf('power_action', { action: 'shutdown' }, rc)).toBe('confirm');
    expect(reg.riskOf('close_window', { target: 'firefox' }, rc)).toBe('safe');
    expect(reg.riskOf('close_window', { target: 'firefox', all: true }, rc)).toBe('confirm');
    expect(reg.riskOf('run_command', { command: 'ls' }, rc)).toBe('confirm');
    expect(reg.riskOf('set_volume', { level: 20 }, rc)).toBe('safe');
    expect(reg.riskOf('run_routine', { name: 'good night' }, rc)).toBe('safe');
    expect(reg.riskOf('nonexistent', {}, rc)).toBe('confirm');
    expect(reg.riskOf('power_action', { action: 'explode' }, rc)).toBe('confirm');
  });

  it('routines containing risky steps need confirmation', () => {
    routines.save({ name: 'bedtime', description: '', triggers: [], steps: [{ tool: 'power_action', input: { action: 'suspend' } }] });
    expect(reg.riskOf('run_routine', { name: 'bedtime' }, rc)).toBe('confirm');
  });

  it('validates inputs with readable errors', () => {
    expect(reg.validate('set_volume', { level: 150 })).toMatchObject({ ok: false });
    expect(reg.validate('set_volume', { level: 10, change: 5 })).toMatchObject({ ok: false, error: expect.stringContaining('exactly one') });
    expect(reg.validate('set_volume', { change: -10 })).toMatchObject({ ok: true });
  });

  it('produces API-ready schemas with unique names', () => {
    const tools = reg.anthropicTools();
    expect(new Set(tools.map((t) => t.name)).size).toBe(tools.length);
    for (const t of tools) {
      expect(t.name).toMatch(/^[a-z_]{3,64}$/);
      expect(t.input_schema.type).toBe('object');
      expect(JSON.stringify(t.input_schema)).not.toContain('$schema');
    }
    expect(reg.anthropicTools()).toBe(tools); // cached: identical across requests for prompt caching
  });
});

describe('battery monitor', () => {
  it('alerts once per threshold while discharging and resets when charging', async () => {
    const n = notifier();
    let battery = { percent: 25, charging: false, full: false, present: true };
    const mon = new BatteryMonitor(n.notifier, () => battery);
    expect(await mon.check()).toBeNull();
    battery = { ...battery, percent: 19 };
    expect(await mon.check()).toContain('19 percent');
    expect(await mon.check()).toBeNull();
    battery = { ...battery, percent: 4 };
    expect(await mon.check()).toContain('critically low');
    battery = { ...battery, charging: true };
    expect(await mon.check()).toBeNull();
    battery = { ...battery, charging: false, percent: 18 };
    expect(await mon.check()).toContain('18 percent');
  });
});

describe('package name safety', () => {
  const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig(), exec: new FakeExec() });
  it('rejects names that would be parsed as pacman flags', () => {
    for (const bad of ['-dd', '--hookdir', '.hidden', 'a b', 'x;rm', 'pkg/../x', '']) expect(reg.validate('install_package', { name: bad }).ok, bad).toBe(false);
    for (const good of ['firefox', 'python-numpy', 'lib32-mesa', 'gtk+3', 'r8168-dkms', '0ad']) expect(reg.validate('install_package', { name: good }).ok, good).toBe(true);
  });
});
