/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { voiceControl } from '../src/tools/voice.js';
import { ToolRegistry, ALL_TOOLS } from '../src/tools/registry.js';
import { testConfig } from '../src/config.js';
import { FakeExec } from './helpers.js';

let server: Server | null = null;
afterEach(() => server?.close());

describe('voice control channel', () => {
  it('sends a command to the voice client and reads its answer', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'jv-')), 'voice.sock');
    const got: string[] = [];
    server = createServer((c) => c.on('data', (d) => (got.push(d.toString().trim()), c.end('ok muted\n'))));
    await new Promise<void>((r) => server!.listen(path, r));
    expect(await voiceControl('mute', path)).toBe('ok muted');
    expect(got).toEqual(['mute']);
  });

  it('explains when the voice client is not running', async () => {
    await expect(voiceControl('status', '/nonexistent/voice.sock')).rejects.toThrow(/isn't running/);
  });
});

describe('phone (KDE Connect)', () => {
  it('only offers phone tools when kdeconnect-cli exists, and rings the paired phone', async () => {
    const none = new ToolRegistry(ALL_TOOLS, { config: testConfig(), exec: new FakeExec() });
    expect(none.names()).not.toContain('ring_phone');
    const exec = new FakeExec().on('kdeconnect-cli', (a) => (a[0] === '--list-available' ? 'abc123 iPhone\n' : ''));
    const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig(), exec });
    const r = await reg.execute('ring_phone', {}, { exec, config: testConfig() } as any);
    expect(r.output.text).toBe('Ringing iPhone.');
    expect(exec.commands()).toContain('kdeconnect-cli -d abc123 --ring');
    const off = new FakeExec().on('kdeconnect-cli', () => '');
    const r2 = await new ToolRegistry(ALL_TOOLS, { config: testConfig(), exec: off }).execute('ring_phone', {}, { exec: off, config: testConfig() } as any);
    expect(r2.ok).toBe(false);
    expect(r2.output.text).toMatch(/isn't connected/);
  });
});
