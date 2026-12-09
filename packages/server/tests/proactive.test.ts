/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dueKey, parseSpec, ScheduleRunner, ScheduleStore } from '../src/services/schedules.js';
import { Presence } from '../src/services/presence.js';
import { Notifier } from '../src/services/notifier.js';
import { EventBus } from '../src/events.js';
import { openDatabase } from '../src/db.js';
import { FakeExec } from './helpers.js';

describe('schedules', () => {
  it('parses schedule phrases', () => {
    expect(parseSpec('weekdays 8:30')).toMatchObject({ hour: 8, minute: 30 });
    expect([...parseSpec('weekdays 8:30').days]).toEqual([1, 2, 3, 4, 5]);
    expect(parseSpec('daily 9pm')).toMatchObject({ hour: 21, minute: 0 });
    expect([...parseSpec('mon, wed, fri at 18:00').days]).toEqual([1, 3, 5]);
    expect(() => parseSpec('sometimes 9')).toThrow(/Unknown day/);
    expect(() => parseSpec('daily 25:00')).toThrow(/invalid time/);
  });

  it('runs a due schedule once per day and skips disabled ones', async () => {
    const store = new ScheduleStore(openDatabase(':memory:'));
    store.seedPresets();
    store.save({ name: 'standup', spec: 'weekdays 10:15', prompt: 'remind me about standup', enabled: true });
    store.setEnabled('evening recap', false);
    const ran: string[] = [];
    const runner = new ScheduleRunner(store, async (s) => void ran.push(s.name));
    const tue1015 = new Date(2026, 11, 8, 10, 15, 5);
    expect(dueKey('weekdays 10:15', tue1015)).not.toBeNull();
    await runner.tick(tue1015);
    await runner.tick(new Date(2026, 11, 8, 10, 15, 40)); // same minute: not again
    await runner.tick(new Date(2026, 11, 8, 21, 30)); // recap is off
    await runner.tick(new Date(2026, 11, 9, 9, 0)); // morning briefing, preset
    expect(ran).toEqual(['standup', 'morning briefing']);
  });
});

describe('presence and away routing', () => {
  function setup() {
    let locked = false;
    const exec = new FakeExec().on('pgrep', () => (locked ? { stdout: '1234\n', stderr: '', code: 0 } : { stdout: '', stderr: '', code: 1 })).on('notify-send', () => '');
    const dir = mkdtempSync(join(tmpdir(), 'jarvis-presence-'));
    const presence = new Presence(exec, 60, join(dir, 'idle'));
    const events = new EventBus();
    const spoken: string[] = [];
    events.on('assistant:announce', (a) => spoken.push(a.text));
    const notifier = new Notifier(exec, events, 'JARVIS');
    notifier.presence = presence;
    presence.onReturn(() => notifier.welcomeBack());
    return { presence, notifier, spoken, dir, lock: (v: boolean) => (locked = v) };
  }

  it('holds announcements while the screen is locked and recaps them on return', async () => {
    const t = setup();
    await t.notifier.notify('Your download finished.', 'job');
    expect(t.spoken).toEqual(['Your download finished.']);
    t.lock(true);
    await t.presence.tick();
    expect(t.presence.away).toBe(true);
    await t.notifier.notify('The build failed.', 'job');
    expect(t.spoken).toHaveLength(1); // not spoken to an empty room
    t.lock(false);
    await t.presence.tick();
    expect(t.spoken.at(-1)).toBe('Welcome back. While you were away: The build failed.');
  });

  it('treats the optional idle flag as away', async () => {
    const t = setup();
    writeFileSync(join(t.dir, 'idle'), '');
    expect(await t.presence.detect()).toBe('away');
    rmSync(join(t.dir, 'idle'));
    expect(await t.presence.detect()).toBe('present');
  });

  it('nudges a break after continuous time at the laptop, then not again for a while', async () => {
    const t = setup();
    const nudges: number[] = [];
    t.presence.onBreakNudge((m) => nudges.push(m));
    const start = Date.now();
    await t.presence.tick(start + 30 * 60_000);
    await t.presence.tick(start + 61 * 60_000);
    await t.presence.tick(start + 70 * 60_000);
    expect(nudges).toEqual([61]);
  });
});
