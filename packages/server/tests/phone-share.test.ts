/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildServices, type Services } from '../src/container.js';
import { createApp } from '../src/app.js';
import { testConfig } from '../src/config.js';
import { safeFileName } from '../src/api/phone.js';
import { FakeExec, FAKE_APPS } from './helpers.js';

const KEY = 'test-key-0123456789abcdef0123456789';
const shareDir = mkdtempSync(join(tmpdir(), 'jarvis-share-'));
let server: Server;
let base: string;
let services: Services;
let exec: FakeExec;
let clipboard = '';

beforeAll(async () => {
  exec = new FakeExec()
    .on('wl-copy', (_a, call) => {
      clipboard = call.input ?? '';
      return '';
    })
    .on('grim', (args) => {
      writeFileSync(args.at(-1)!, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return '';
    });
  services = buildServices(testConfig({ RATE_LIMIT_PER_MINUTE: '1000', SHARE_DIR: shareDir }), { exec, createMessage: null, scanApps: () => FAKE_APPS, environment: async () => ({}) });
  server = createServer(createApp(services, '/nonexistent'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  services.shutdown();
});

const post = (body: string | Buffer, headers: Record<string, string>, key = KEY) =>
  fetch(`${base}/api/share`, { method: 'POST', body, headers: { Authorization: `Bearer ${key}`, ...headers } });

describe('phone → laptop share', () => {
  it('needs the API key', async () => {
    const r = await post('hello', { 'Content-Type': 'text/plain' }, 'wrong-key-wrong-key-wrong-key-xx');
    expect(r.status).toBe(401);
    expect(clipboard).toBe('');
  });

  it('opens shared links in the browser', async () => {
    const r = await post(JSON.stringify({ url: 'https://example.com/article' }), { 'Content-Type': 'application/json' });
    expect(await r.json()).toMatchObject({ status: 'success', reply: 'Got it: the link example.com.' });
    expect(exec.commands()).toContain('xdg-open https://example.com/article');
    const bad = await post(JSON.stringify({ url: 'file:///etc/passwd' }), { 'Content-Type': 'application/json' });
    expect(bad.status).toBe(400);
  });

  it('puts shared text on the clipboard (a bare link still opens)', async () => {
    await post('meeting at 5 in room 204', { 'Content-Type': 'text/plain' });
    expect(clipboard).toBe('meeting at 5 in room 204');
    await post('https://news.ycombinator.com/', { 'Content-Type': 'text/plain' });
    expect(exec.commands()).toContain('xdg-open https://news.ycombinator.com/');
  });

  it('saves files safely, never outside the share folder, never overwriting', async () => {
    const r1 = await post(Buffer.from('photo-bytes'), { 'Content-Type': 'image/jpeg', 'X-Filename': encodeURIComponent('../../.bashrc') });
    expect(r1.status).toBe(200);
    await post(Buffer.from('second'), { 'Content-Type': 'image/jpeg', 'X-Filename': 'IMG_0001.jpg' });
    await post(Buffer.from('third'), { 'Content-Type': 'image/jpeg', 'X-Filename': 'IMG_0001.jpg' });
    const files = readdirSync(shareDir).sort();
    expect(files).toEqual(['IMG_0001 (1).jpg', 'IMG_0001.jpg', 'bashrc']);
    expect(readFileSync(join(shareDir, 'IMG_0001 (1).jpg'), 'utf8')).toBe('third');
    expect(safeFileName('a/b\\c\x00d.txt')).toBe('cd.txt');
    expect(safeFileName('')).toMatch(/^shared-/);
  });
});

describe('Siri extras', () => {
  it('reports laptop status in one line and sends a screenshot', async () => {
    const s = await fetch(`${base}/api/status`, { headers: { Authorization: `Bearer ${KEY}` } });
    expect(((await s.json()) as any).reply).toMatch(/\./);
    const shot = await fetch(`${base}/api/screenshot`, { headers: { Authorization: `Bearer ${KEY}` } });
    expect(shot.headers.get('content-type')).toBe('image/jpeg');
    expect((await fetch(`${base}/api/screenshot`)).status).toBe(401);
  });
});
