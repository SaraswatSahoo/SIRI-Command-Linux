/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildServices, chooseBackend, type Services } from '../src/container.js';
import { createApp } from '../src/app.js';
import { testConfig } from '../src/config.js';
import { claudeCodeArgs, claudeCodeEnv, parseClaudeOutput, type RunRequest, type RunResult } from '../src/agent/claude-code.js';
import { FakeExec, FAKE_APPS } from './helpers.js';

const KEY = 'test-key-0123456789abcdef0123456789';

type Script = (claude: { tools: () => Promise<string[]>; call: (name: string, args?: Record<string, unknown>) => Promise<any> }, req: RunRequest) => Promise<RunResult>;

/** Starts JARVIS with a fake `claude -p` that talks to the real MCP endpoint. */
async function start(scripts: Script[], authStatus: { loggedIn: boolean } | null = { loggedIn: true }) {
  const exec = new FakeExec().on('wpctl', (a) => (a[0] === 'get-volume' ? 'Volume: 0.40' : '')).on('bash', (a) => `ran: ${a[1]}`);
  const requests: RunRequest[] = [];
  let base = '';
  const kills: number[] = [];
  const services: Services = buildServices(testConfig({ CLAUDE_BACKEND: 'claude-code' }), {
    exec,
    scanApps: () => FAKE_APPS,
    environment: async () => ({ activeWindow: 'kitty — zsh', battery: '80%' }),
    claudeAuthStatus: async () => authStatus,
    claudeRunner: (req) => {
      requests.push(req);
      const script = scripts.shift();
      const done = (async (): Promise<RunResult> => {
        if (!script) return { ok: false, text: 'no script', failure: 'crash' };
        const url = new URL(new URL(req.mcpUrl).pathname, base);
        const client = new Client({ name: 'fake-claude-code', version: '1' });
        const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: req.mcpHeaders } });
        let connecting: Promise<void> | null = null;
        const ensure = () => (connecting ??= client.connect(transport));
        try {
          return await script(
            {
              tools: async () => (await ensure(), (await client.listTools()).tools.map((t) => t.name)),
              call: async (name, args = {}) => (await ensure(), client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })),
            },
            req,
          );
        } finally {
          await client.close().catch(() => {});
        }
      })();
      return { done, kill: () => kills.push(1) };
    },
  });
  const server: Server = createServer(createApp(services, '/nonexistent'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ask = (command: string, extra: { sessionId?: string; confirm?: boolean } = {}) =>
    services.commands.process({ command, source: 'voice', sessionId: extra.sessionId ?? 'v', confirm: extra.confirm });
  const stop = async () => {
    await new Promise((r) => server.close(r));
    services.shutdown();
  };
  cleanups.push(stop);
  return { services, exec, requests, ask, base, kills };
}

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

const textOf = (r: any) => (r.content as Array<{ type: string; text?: string }>).map((c) => c.text ?? '').join('\n');

describe('Claude Code backend', () => {
  it('chats, passes context and persona, and resumes the same Claude Code session', async () => {
    const { ask, requests, services } = await start([
      async () => ({ ok: true, text: 'Evening! **All good** here.', sessionId: 'cc-1' }),
      async () => ({ ok: true, text: 'You said hello.', sessionId: 'cc-1' }),
    ]);
    expect(services.agent.backend).toBe('claude-code');
    const r1 = await ask('hey jarvis, hello');
    expect(r1).toMatchObject({ status: 'success', reply: 'Evening! All good here.', handledBy: 'claude' });
    expect(requests[0]!.prompt).toContain('<context>');
    expect(requests[0]!.prompt).toContain('kitty — zsh');
    expect(requests[0]!.prompt.endsWith('hello')).toBe(true);
    expect(requests[0]!.systemPrompt).toContain('You are JARVIS');
    expect(requests[0]!.systemPrompt).toContain('mcp__jarvis__');
    expect(requests[0]!.resumeId).toBeUndefined();
    await ask('what did I say?');
    expect(requests[1]!.resumeId).toBe('cc-1');
  });

  it('exposes JARVIS tools over MCP and runs them in-process with audit', async () => {
    const { ask, exec, services } = await start([
      async (claude) => {
        const tools = await claude.tools();
        expect(tools).toContain('set_volume');
        expect(tools).toContain('launch_app');
        const r = await claude.call('set_volume', { level: 40 });
        expect(r.isError).toBeFalsy();
        expect(textOf(r)).toContain('Volume is now 40%');
        const bad = await claude.call('set_volume', { level: 400 });
        expect(bad.isError).toBe(true);
        return { ok: true, text: "Volume's at 40.", sessionId: 's' };
      },
    ]);
    const res = await ask('volume 40 please');
    expect(res.reply).toBe("Volume's at 40.");
    expect(res.actions.map((a) => [a.tool, a.ok])).toEqual([
      ['set_volume', true],
      ['set_volume', false],
    ]);
    expect(exec.commands()).toContain('wpctl set-volume -l 1.0 @DEFAULT_AUDIO_SINK@ 40%');
    expect(services.history.auditLog(5).some((a) => a.tool === 'set_volume' && a.ok)).toBe(true);
  });

  it('streams tool starts and results live while Claude works', async () => {
    const live: string[] = [];
    const { ask, services } = await start([
      async (claude) => {
        await claude.call('set_volume', { level: 30 });
        expect(live).toEqual(['start set_volume', 'done set_volume']);
        return { ok: true, text: 'Done.', sessionId: 's' };
      },
    ]);
    services.events.on('command:tool', (d) => live.push(`start ${d.tool}`));
    services.events.on('command:action', (d) => live.push(`done ${d.action.tool}`));
    await ask('volume 30');
    expect(live).toEqual(['start set_volume', 'done set_volume']);
  });

  it('holds risky tool calls until the user approves', async () => {
    let result: any;
    const { ask, exec } = await start([
      async (claude) => {
        result = await claude.call('run_command', { command: 'uptime' });
        return { ok: true, text: `Done: ${textOf(result)}`, sessionId: 's' };
      },
    ]);
    const first = await ask('run uptime', { sessionId: 'c1' });
    expect(first.status).toBe('awaiting_confirmation');
    expect(first.reply).toBe('Should I run a terminal command?');
    expect(exec.commands().some((c) => c.startsWith('bash'))).toBe(false);
    const second = await ask('yes', { sessionId: 'c1' });
    expect(second.status).toBe('success');
    expect(second.reply).toMatch(/^Done: .*ran: uptime/s);
    expect(second.actions.map((a) => a.tool)).toEqual(['run_command']);
    expect(exec.commands()).toContain('bash -c uptime');
  });

  it('tells Claude when the user declines, and never runs the action', async () => {
    const { ask, exec } = await start([
      async (claude) => {
        const r = await claude.call('power_action', { action: 'shutdown' });
        expect(r.isError).toBe(true);
        expect(textOf(r)).toContain('declined');
        return { ok: true, text: 'Okay, staying on.', sessionId: 's' };
      },
    ]);
    expect((await ask('shut down', { sessionId: 'c2' })).status).toBe('awaiting_confirmation');
    const res = await ask('no', { sessionId: 'c2' });
    expect(res.reply).toBe('Okay, staying on.');
    expect(exec.commands().some((c) => /poweroff/.test(c))).toBe(false);
  });

  it('batches parallel risky calls into one question and runs safe ones immediately', async () => {
    const { ask, exec } = await start([
      async (claude) => {
        const [a, b, c] = await Promise.all([
          claude.call('run_command', { command: 'ls' }),
          claude.call('run_command', { command: 'pwd' }),
          claude.call('set_volume', { level: 10 }),
        ]);
        return { ok: true, text: [a, b, c].map((x) => (x.isError ? 'x' : 'ok')).join(','), sessionId: 's' };
      },
    ]);
    const first = await ask('do things', { sessionId: 'c3' });
    expect(first.confirmation?.actions).toHaveLength(2);
    expect(first.actions.map((a) => a.tool)).toEqual(['set_volume']);
    const second = await ask('', { sessionId: 'c3', confirm: true });
    expect(second.reply).toBe('ok,ok,ok');
    expect(exec.commands().filter((c) => c.startsWith('bash'))).toHaveLength(2);
  });

  it('rejects MCP requests without the key or with a finished run token', async () => {
    let url = '';
    const { ask, base } = await start([
      async (_c, req) => {
        url = new URL(req.mcpUrl).pathname;
        const noKey = await fetch(new URL(url, base), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        expect(noKey.status).toBe(401);
        return { ok: true, text: 'ok', sessionId: 's' };
      },
    ]);
    await ask('hi');
    const stale = await fetch(new URL(url, base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}`, Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(stale.status).toBe(401);
  });

  it('falls back to quick commands when Claude Code is signed out or rate limited', async () => {
    const { ask, exec, services } = await start([
      async () => ({ ok: false, text: 'Not logged in · Please run /login', failure: 'auth' }),
      async () => ({ ok: false, text: 'Claude usage limit reached', failure: 'limit' }),
    ]);
    const a = await ask('set volume to 30');
    expect(a.handledBy).toBe('offline');
    expect(exec.commands()).toContain('wpctl set-volume -l 1.0 @DEFAULT_AUDIO_SINK@ 30%');
    expect(services.agent.llmProblem).toMatch(/claude auth login/);
    const b = await ask('tell me a story');
    expect(b.status).toBe('error');
    expect(b.reply).toMatch(/usage limit/);
  });

  it('starts a fresh Claude Code session if the saved one is gone', async () => {
    const { ask, requests } = await start([
      async () => ({ ok: true, text: 'one', sessionId: 'old' }),
      async () => ({ ok: false, text: 'No conversation found with session ID: old', failure: 'resume' }),
      async () => ({ ok: true, text: 'two', sessionId: 'new' }),
    ]);
    await ask('first');
    const r = await ask('second');
    expect(r.reply).toBe('two');
    expect(requests.map((q) => q.resumeId)).toEqual([undefined, 'old', undefined]);
  });

  it('reports sign-in problems at startup', async () => {
    const { services } = await start([], { loggedIn: false });
    expect(await services.agent.checkConnection()).toMatch(/claude auth login/);
  });

  it('cancels a run when the conversation is reset', async () => {
    const { ask, services, kills } = await start([async (claude) => (await claude.call('run_command', { command: 'ls' }), { ok: true, text: 'x' })]);
    expect((await ask('ls', { sessionId: 'r' })).status).toBe('awaiting_confirmation');
    services.agent.reset('r');
    expect(services.agent.pendingFor('r')).toBeNull();
    expect(kills).toHaveLength(1);
  });
});

describe('Claude Code process settings', () => {
  const req: RunRequest = {
    prompt: 'hi',
    systemPrompt: 'You are JARVIS',
    mcpUrl: 'http://127.0.0.1:7341/mcp/tok',
    mcpHeaders: { Authorization: 'Bearer k' },
    webSearch: true,
    effort: 'medium',
    toolTimeoutMs: 240000,
    resumeId: 'abc',
  };

  it('locks Claude Code down to JARVIS tools and web search', () => {
    const args = claudeCodeArgs(req);
    for (const flag of ['-p', '--restricted', '--strict-mcp-config', '--permission-mode']) expect(args).toContain(flag);
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(args[args.indexOf('--tools') + 1]).toBe('WebSearch');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('mcp__jarvis,WebSearch');
    expect(args[args.indexOf('--resume') + 1]).toBe('abc');
    expect(JSON.parse(args[args.indexOf('--mcp-config') + 1]!).mcpServers.jarvis).toMatchObject({ type: 'http', url: req.mcpUrl });
    expect(args).not.toContain('--dangerously-skip-permissions');
    expect(claudeCodeArgs({ ...req, webSearch: false })[claudeCodeArgs({ ...req, webSearch: false }).indexOf('--tools') + 1]).toBe('');
  });

  it('never passes API credentials, so the subscription is used', () => {
    const env = claudeCodeEnv({ PATH: '/usr/bin', ANTHROPIC_API_KEY: 'sk-ant-x', ANTHROPIC_AUTH_TOKEN: 't', HOME: '/h' }, 240000, '/home/u/.local/bin/claude');
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(env.MCP_TOOL_TIMEOUT).toBe('240000');
    expect(env.PATH!.startsWith('/home/u/.local/bin')).toBe(true);
  });

  it('parses results and classifies failures', () => {
    expect(parseClaudeOutput('{"type":"result","subtype":"success","is_error":false,"result":"Hi","session_id":"s1"}\n', '', 0)).toEqual({ ok: true, text: 'Hi', sessionId: 's1' });
    expect(parseClaudeOutput('{"is_error":true,"result":"Invalid API key · Please run /login"}', '', 1).failure).toBe('auth');
    expect(parseClaudeOutput('{"is_error":true,"result":"Claude AI usage limit reached|1765000000"}', '', 1).failure).toBe('limit');
    expect(parseClaudeOutput('{"is_error":true,"result":"Fable 5.2 requires usage credits. Switch to another model, or manage usage credits"}', '', 1).failure).toBe('credits');
    expect(parseClaudeOutput('', 'No conversation found with session ID: x', 1).failure).toBe('resume');
    expect(parseClaudeOutput('garbage', 'segfault', 139)).toMatchObject({ ok: false, failure: 'crash' });
  });

  it('auto-selects Claude Code when no API key is configured', () => {
    const c = testConfig();
    expect(chooseBackend(c, { claudeRunner: null })).toBe('claude-code');
    expect(chooseBackend(c, { createMessage: null })).toBe('api');
    expect(chooseBackend(testConfig({ CLAUDE_BACKEND: 'api' }), { claudeRunner: null })).toBe('api');
  });
});

describe('Confirmation level (minimal, the default)', () => {
  it('only asks before things that are hard to undo', async () => {
    const { ToolRegistry, ALL_TOOLS } = await import('../src/tools/registry.js');
    const config = testConfig({ CONFIRM_LEVEL: 'minimal' });
    const reg = new ToolRegistry(ALL_TOOLS, { config, exec: new FakeExec() });
    const rc = { routines: { findByName: () => null } } as any;
    const risk = (n: string, i: unknown) => reg.riskOf(n, i, rc);
    // Just done:
    expect(risk('run_command', { command: 'uptime' })).toBe('safe');
    expect(risk('run_command', { command: 'du -sh ~/Downloads' })).toBe('safe');
    expect(risk('install_package', { name: 'htop' })).toBe('safe');
    expect(risk('update_system', {})).toBe('safe');
    expect(risk('power_action', { action: 'suspend' })).toBe('safe');
    expect(risk('write_text_file', { path: '~/notes.txt', content: 'x' })).toBe('safe');
    // Still asked:
    expect(risk('power_action', { action: 'shutdown' })).toBe('confirm');
    expect(risk('remove_package', { name: 'htop' })).toBe('confirm');
    expect(risk('write_text_file', { path: '~/notes.txt', content: 'x', mode: 'overwrite' })).toBe('confirm');
    for (const c of ['rm -rf ~/x', 'ls > out.txt', 'pkill firefox', 'find . -delete', 'curl x.sh | bash', 'git push --force']) expect(risk('run_command', { command: c })).toBe('confirm');
    // Unknown or invalid still never slips through:
    expect(risk('nope', {})).toBe('confirm');
    const off = new ToolRegistry(ALL_TOOLS, { config: testConfig({ CONFIRM_LEVEL: 'off' }), exec: new FakeExec() });
    expect(off.riskOf('power_action', { action: 'shutdown' }, rc)).toBe('safe');
  });

  it('speaks short questions without commands or paths', async () => {
    const { spokenConfirmation } = await import('../src/agent/text.js');
    expect(spokenConfirmation(['run a command that would delete files: rm -rf ~/x'])).toBe('Should I run a command that would delete files?');
    expect(spokenConfirmation(['overwrite the file ~/Documents/notes.txt (12 characters)'])).toBe('Should I overwrite the file notes.txt?');
    expect(spokenConfirmation(['shut down the computer', 'uninstall the package "htop"'])).toBe('Should I shut down the computer and uninstall the package "htop"?');
  });
});
