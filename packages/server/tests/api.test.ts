/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as ioClient } from 'socket.io-client';
import { buildServices, type Services } from '../src/container.js';
import { createApp, allowedOrigins } from '../src/app.js';
import { attachSocket } from '../src/api/socket.js';
import { testConfig } from '../src/config.js';
import { FakeClaude, FakeExec, FAKE_APPS, text, toolUse } from './helpers.js';

const KEY = 'test-key-0123456789abcdef0123456789';
let server: Server;
let base: string;
let services: Services;
const claude = new FakeClaude();

beforeAll(async () => {
  const exec = new FakeExec().on('wpctl', (a) => (a[0] === 'get-volume' ? 'Volume: 0.25' : '')).on('bash', () => 'ok');
  services = buildServices(testConfig({ RATE_LIMIT_PER_MINUTE: '1000' }), {
    exec,
    createMessage: claude.create,
    scanApps: () => FAKE_APPS,
    environment: async () => ({}),
  });
  server = createServer(createApp(services, '/nonexistent'));
  attachSocket(server, services, allowedOrigins(services.config));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  services.shutdown();
});

const call = (path: string, init: RequestInit & { auth?: 'bearer' | 'header' | 'none' | string } = {}) => {
  const headers = new Headers(init.headers);
  const auth = init.auth ?? 'bearer';
  if (auth === 'bearer') headers.set('Authorization', `Bearer ${KEY}`);
  else if (auth === 'header') headers.set('X-API-Key', KEY);
  else if (auth !== 'none') headers.set('Authorization', `Bearer ${auth}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(base + path, { ...init, headers });
};

describe('HTTP API', () => {
  it('health is public, everything else needs the key', async () => {
    const h = await call('/api/health', { auth: 'none' });
    expect(h.status).toBe(200);
    expect(await h.json().then((x): any => x)).toMatchObject({ status: 'ok', assistant: 'JARVIS', llm: { configured: true } });
    expect((await call('/api/history', { auth: 'none' })).status).toBe(401);
    expect((await call('/api/history', { auth: 'wrong-key-wrong-key-wrong' })).status).toBe(401);
    expect((await call('/api/history', { auth: 'header' })).status).toBe(200);
    expect((await call('/api/command', { method: 'POST', auth: 'none', body: JSON.stringify({ command: 'shutdown' }) })).status).toBe(401);
  });

  it('sets security headers and hides the framework', async () => {
    const r = await call('/api/health');
    expect(r.headers.get('x-powered-by')).toBeNull();
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('runs a command (JSON) and returns the Siri-friendly shape', async () => {
    claude.script([toolUse('get_audio_status', {})], [text('Volume is at 25 percent.')]);
    const r = await call('/api/command', { method: 'POST', body: JSON.stringify({ command: 'what is the volume', source: 'siri' }) });
    const body = await r.json().then((x): any => x);
    expect(r.status).toBe(200);
    expect(body).toMatchObject({ status: 'success', reply: 'Volume is at 25 percent.', voiceResponse: 'Volume is at 25 percent.', sessionId: 'siri', awaitingConfirmation: false });
    expect(body.actions[0]).toMatchObject({ tool: 'get_audio_status', ok: true });
  });

  it('accepts plain-text bodies and the "text" field', async () => {
    claude.script([text('Hi there.')], [text('Hello again.')]);
    const r1 = await call('/api/command', { method: 'POST', body: 'hello jarvis', headers: { 'Content-Type': 'text/plain' } });
    expect((await r1.json().then((x): any => x)).reply).toBe('Hi there.');
    const r2 = await call('/api/command', { method: 'POST', body: JSON.stringify({ text: 'hello' }) });
    expect((await r2.json().then((x): any => x)).reply).toBe('Hello again.');
  });

  it('does nothing on an empty command (no more surprise YouTube)', async () => {
    const before = claude.requests.length;
    const r = await call('/api/command', { method: 'POST', body: JSON.stringify({ command: '   ' }) });
    expect(await r.json().then((x): any => x)).toMatchObject({ status: 'error', reply: "Sorry, I didn't catch that." });
    expect(claude.requests.length).toBe(before);
  });

  it('runs the confirmation round trip over HTTP', async () => {
    claude.script([toolUse('run_command', { command: 'whoami' })], [text('You are you.')]);
    const first = await (await call('/api/command', { method: 'POST', body: JSON.stringify({ command: 'whoami', sessionId: 'phone' }) })).json().then((x): any => x);
    expect(first.awaitingConfirmation).toBe(true);
    const pending = await (await call('/api/sessions/phone/pending')).json().then((x): any => x);
    expect(pending.pending.actions).toEqual(['run a terminal command: whoami']);
    const second = await (await call('/api/command', { method: 'POST', body: JSON.stringify({ command: 'yes', sessionId: 'phone' }) })).json().then((x): any => x);
    expect(second).toMatchObject({ status: 'success', reply: 'You are you.' });
  });

  it('rejects bad input cleanly', async () => {
    const bad = await call('/api/command', { method: 'POST', body: '{"command":', headers: { 'Content-Type': 'application/json' } });
    expect(bad.status).toBe(400);
    expect((await bad.json().then((x): any => x)).error).toMatch(/not valid JSON/);
    const wrongType = await call('/api/command', { method: 'POST', body: JSON.stringify({ command: 42 }) });
    expect(wrongType.status).toBe(400);
    const badSession = await call('/api/command', { method: 'POST', body: JSON.stringify({ command: 'hi', sessionId: '../../etc' }) });
    expect(badSession.status).toBe(400);
    expect((await call('/api/nope')).status).toBe(404);
  });

  it('lists history and audit log', async () => {
    const history = await (await call('/api/history?limit=5')).json().then((x): any => x);
    expect(history.length).toBeGreaterThan(0);
    expect(history[0]).toHaveProperty('command');
    const audit = await (await call('/api/audit')).json().then((x): any => x);
    expect(audit.some((a: { tool: string }) => a.tool === 'run_command')).toBe(true);
  });

  it('exposes tools, routines and settings', async () => {
    const tools = await (await call('/api/tools')).json().then((x): any => x);
    expect(tools.find((t: { name: string }) => t.name === 'power_action')).toMatchObject({ risk: 'depends' });
    const routines = await (await call('/api/routines')).json().then((x): any => x);
    expect(routines.map((r: { name: string }) => r.name)).toContain('coding mode');
    const settings = await (await call('/api/settings')).json().then((x): any => x);
    expect(settings).toMatchObject({ assistantName: 'JARVIS', model: 'claude-opus-5-5', fallbacks: true });
    expect(JSON.stringify(settings)).not.toContain(KEY);
  });

  it('saves routines with validated steps and runs them from the dashboard', async () => {
    const bad = await call('/api/routines', { method: 'POST', body: JSON.stringify({ name: 'bad', steps: [{ tool: 'set_volume', input: { level: 500 } }] }) });
    expect(bad.status).toBe(400);
    const nested = await call('/api/routines', { method: 'POST', body: JSON.stringify({ name: 'loop', steps: [{ tool: 'run_routine', input: { name: 'loop' } }] }) });
    expect(nested.status).toBe(400);
    const ok = await (await call('/api/routines', { method: 'POST', body: JSON.stringify({ name: 'Quiet', steps: [{ tool: 'set_volume', input: { level: 10 } }] }) })).json().then((x): any => x);
    const run = await (await call(`/api/routines/${ok.id}/run`, { method: 'POST' })).json().then((x): any => x);
    expect(run.status).toBe('success');
    expect(run.actions.map((a: { tool: string }) => a.tool)).toEqual(['set_volume', 'run_routine']);
    expect((await call(`/api/routines/${ok.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await call(`/api/routines/${ok.id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('manages memories', async () => {
    const m = await (await call('/api/memories', { method: 'POST', body: JSON.stringify({ content: 'User drinks black coffee', category: 'preference' }) })).json().then((x): any => x);
    expect(m.id).toBeTypeOf('number');
    expect((await (await call('/api/memories?q=coffee')).json().then((x): any => x))[0].id).toBe(m.id);
    expect((await call(`/api/memories/${m.id}`, { method: 'PUT', body: JSON.stringify({ content: 'User drinks green tea' }) })).status).toBe(200);
    expect((await call('/api/memories/abc', { method: 'DELETE' })).status).toBe(400);
    expect((await call(`/api/memories/${m.id}`, { method: 'DELETE' })).status).toBe(200);
  });

  it('lists and cancels reminders', async () => {
    const r = services.reminders.create('drink water', new Date(Date.now() + 3600_000));
    const list = await (await call('/api/reminders')).json().then((x): any => x);
    expect(list.upcoming.map((x: { id: number }) => x.id)).toContain(r.id);
    expect((await call(`/api/reminders/${r.id}/cancel`, { method: 'POST' })).status).toBe(200);
    expect((await call(`/api/reminders/${r.id}/cancel`, { method: 'POST' })).status).toBe(404);
  });

  it('serves a hint at / when the dashboard is not built', async () => {
    const r = await fetch(`${base}/`);
    expect(await r.text()).toContain('JARVIS is running');
  });
});

describe('WebSocket', () => {
  it('rejects connections without the key', async () => {
    const sock = ioClient(base, { auth: { token: 'nope' }, transports: ['websocket'], reconnection: false });
    const err = await new Promise<Error>((res) => sock.on('connect_error', res));
    expect(err.message).toBe('unauthorized');
    sock.close();
  });

  it('streams command events and announcements to authorized clients', async () => {
    const sock = ioClient(base, { auth: { token: KEY }, transports: ['websocket'], reconnection: false });
    await new Promise<void>((res, rej) => {
      sock.on('connect', () => res());
      sock.on('connect_error', rej);
    });
    const events: string[] = [];
    sock.on('command:started', () => events.push('started'));
    sock.on('command:action', () => events.push('action'));
    const completed = new Promise((res) => sock.on('command:completed', res));
    const announced = new Promise<{ text: string }>((res) => sock.on('assistant:announce', res));

    claude.script([toolUse('set_volume', { level: 30 })], [text('Done.')]);
    await call('/api/command', { method: 'POST', body: JSON.stringify({ command: 'volume 30' }) });
    await completed;
    expect(events).toEqual(['started', 'action']);

    services.events.announce('Reminder: stand up', 'reminder');
    expect((await announced).text).toBe('Reminder: stand up');
    sock.close();
  });
});
