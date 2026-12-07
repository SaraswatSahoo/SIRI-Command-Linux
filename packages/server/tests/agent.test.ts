import { afterEach, describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { buildServices } from '../src/container.js';
import { testConfig } from '../src/config.js';
import type { AppConfig } from '../src/config.js';
import { FakeClaude, FakeExec, FAKE_APPS, text, toolUse } from './helpers.js';

function setup(opts: { config?: Partial<Record<keyof AppConfig, string>>; claude?: FakeClaude | null } = {}) {
  const exec = new FakeExec()
    .on('wpctl', (args) => (args[0] === 'get-volume' ? 'Volume: 0.40' : ''))
    .on('bash', (args) => ({ stdout: `ran: ${args[1]}`, code: 0 }))
    .on('uwsm', () => '');
  const claude = opts.claude === undefined ? new FakeClaude() : opts.claude;
  const services = buildServices(testConfig(opts.config), {
    exec,
    createMessage: claude ? claude.create : null,
    scanApps: () => FAKE_APPS,
    environment: async () => ({ activeWindow: 'Firefox — GitHub', battery: '80%, charging' }),
  });
  const ask = (command: string, extra: { sessionId?: string; confirm?: boolean; source?: 'siri' | 'voice' | 'dashboard' } = {}) =>
    services.commands.process({ command, source: extra.source ?? 'dashboard', sessionId: extra.sessionId, confirm: extra.confirm });
  return { exec, claude: claude!, services, ask };
}

const apiError = (Cls: unknown, status: number) =>
  new (Cls as new (s: number, e: unknown, m: string, h: Headers) => Error)(status, { type: 'error' }, 'boom', new Headers());

describe('agent: conversation', () => {
  it('answers small talk with plain speech and sends a valid, cache-friendly request', async () => {
    const { claude, ask } = setup();
    claude.script([text("**Doing well**, thanks for asking. How's your day going?")]);
    const res = await ask("hey jarvis how are you");
    expect(res.status).toBe('success');
    expect(res.reply).toBe("Doing well, thanks for asking. How's your day going?");
    expect(res.voiceResponse).toBe(res.reply);
    expect(res.handledBy).toBe('claude');

    const req = claude.requests[0]!;
    expect(req.model).toBe('claude-opus-5-5');
    expect(req.max_tokens).toBe(16000);
    expect(req).not.toHaveProperty('thinking');
    expect(req.output_config).toEqual({ effort: 'medium' });
    expect(req.cache_control).toEqual({ type: 'ephemeral' });
    expect(req.fallbacks).toBe('default');
    expect(req.betas).toContain('server-side-fallback-2026-07-01');
    expect(req).not.toHaveProperty('tool_choice');
    expect(req.tools?.some((t) => 'type' in t && t.type === 'web_search_20260318')).toBe(true);
    const userText = (claude.lastUserContent()[0] as { text: string }).text;
    expect(userText).toContain('<context>');
    expect(userText).toContain('Firefox — GitHub');
    expect(userText.endsWith('how are you')).toBe(true); // wake word stripped
  });

  it('keeps a multi-turn session with identical system prompt and tools', async () => {
    const { claude, ask } = setup();
    claude.script([text('Nice to meet you, Sam.')], [text('Your name is Sam.')]);
    await ask("I'm Sam", { sessionId: 's1' });
    await ask("what's my name?", { sessionId: 's1' });
    const [a, b] = claude.requests;
    expect(b!.messages.length).toBe(3);
    expect(b!.system).toEqual(a!.system);
    expect(JSON.stringify(b!.tools)).toBe(JSON.stringify(a!.tools));
    // Earlier turns are sent byte-identical (append-only history).
    expect(JSON.stringify(b!.messages[0])).toBe(JSON.stringify(a!.messages[0]));
  });

  it('separate sessions do not share history', async () => {
    const { claude, ask } = setup();
    claude.script([text('a')], [text('b')]);
    await ask('one', { sessionId: 'x' });
    await ask('two', { sessionId: 'y' });
    expect(claude.requests[1]!.messages).toHaveLength(1);
  });

  it('serializes concurrent requests in one session', async () => {
    const { claude, ask } = setup();
    claude.script([text('first')], [text('second')]);
    const [r1, r2] = await Promise.all([ask('one', { sessionId: 'z' }), ask('two', { sessionId: 'z' })]);
    expect([r1.reply, r2.reply]).toEqual(['first', 'second']);
    expect(claude.requests[1]!.messages).toHaveLength(3);
  });
});

describe('agent: tools', () => {
  it('runs safe tools, feeds results back, and reports what happened', async () => {
    const { claude, exec, ask } = setup();
    claude.script([text('On it.'), toolUse('set_volume', { level: 40 }), toolUse('launch_app', { name: 'vs code' })], (params) => {
      const results = params.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[];
      expect(results.map((r) => r.is_error ?? false)).toEqual([false, false]);
      expect(results[0]!.content).toContain('Volume is now 40%');
      return [text("Volume's at 40 and VS Code is opening.")];
    });
    const res = await ask('set volume to 40 and open vs code');
    expect(res.reply).toBe("Volume's at 40 and VS Code is opening.");
    expect(res.actions.map((a) => [a.tool, a.ok])).toEqual([
      ['set_volume', true],
      ['launch_app', true],
    ]);
    expect(exec.commands()).toContain('wpctl set-volume -l 1.0 @DEFAULT_AUDIO_SINK@ 40%');
    expect(exec.commands()).toContain('uwsm app -t service -S both -- code.desktop');
  });

  it('turns invalid input and unknown tools into error results, not crashes', async () => {
    const { claude, ask } = setup();
    claude.script([toolUse('set_volume', { level: 999 }), toolUse('teleport', {})], (params) => {
      const results = params.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[];
      expect(results.every((r) => r.is_error)).toBe(true);
      expect(String(results[0]!.content)).toMatch(/Invalid input for set_volume/);
      expect(String(results[1]!.content)).toMatch(/Unknown tool/);
      return [text('Sorry, I fumbled that.')];
    });
    const res = await ask('do weird things');
    expect(res.status).toBe('success');
    expect(res.actions.every((a) => !a.ok)).toBe(true);
  });

  it('reports tool failures from the system honestly', async () => {
    const { claude, exec, ask } = setup();
    exec.on('wpctl', () => ({ code: 1, stderr: 'PipeWire not running' }));
    claude.script([toolUse('set_volume', { level: 10 })], (params) => {
      const r = (params.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0]!;
      expect(r.is_error).toBe(true);
      expect(String(r.content)).toContain('PipeWire not running');
      return [text("I couldn't change the volume; PipeWire isn't running.")];
    });
    expect((await ask('quieter please')).actions[0]!.ok).toBe(false);
  });

  it('runs routines step by step', async () => {
    const { claude, exec, ask } = setup();
    claude.script([toolUse('run_routine', { name: 'Focus mode' })], [text('Focus mode is on.')]);
    exec.on('makoctl', () => '');
    const res = await ask("I need to focus");
    expect(res.status).toBe('success');
    expect(res.actions.map((a) => a.tool)).toEqual(expect.arrayContaining(['run_routine', 'media_control']));
  });

  it('continues after pause_turn (server-side web search)', async () => {
    const { claude, ask } = setup();
    claude.script({ blocks: [text('Let me check.')], stop: 'pause_turn' }, (params) => {
      expect(params.messages.at(-1)!.role).toBe('assistant');
      return [text("It's 12 degrees and cloudy in Bangalore.")];
    });
    const res = await ask("what's the weather");
    expect(res.reply).toBe("It's 12 degrees and cloudy in Bangalore.");
    expect(claude.requests).toHaveLength(2);
  });

  it('stops looping after a step cap', async () => {
    const { claude, ask } = setup();
    for (let i = 0; i < 20; i++) claude.script([toolUse('get_audio_status', {})]);
    const res = await ask('loop forever');
    expect(res.status).toBe('error');
    expect(claude.requests.length).toBeLessThanOrEqual(14);
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('agent: confirmations', () => {
  it('asks before risky actions and runs them on "yes"', async () => {
    const { claude, exec, ask } = setup();
    claude.script([text('Running it.'), toolUse('run_command', { command: 'echo hi' })]);
    const first = await ask('run echo hi', { sessionId: 'c' });
    expect(first.status).toBe('awaiting_confirmation');
    expect(first.awaitingConfirmation).toBe(true);
    expect(first.reply).toBe('Just to confirm, should I run this command: echo hi?');
    expect(first.confirmation?.actions).toEqual(['run this command: echo hi']);
    expect(exec.commands().some((c) => c.startsWith('bash'))).toBe(false);

    claude.script((params) => {
      const r = (params.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0]!;
      expect(r.is_error).toBeFalsy();
      return [text('Done, it printed hi.')];
    });
    const second = await ask('yes go ahead', { sessionId: 'c' });
    expect(second.status).toBe('success');
    expect(exec.commands()).toContain('bash -c echo hi');
    expect(second.reply).toBe('Done, it printed hi.');
  });

  it('does not run risky actions on "no", and tells Claude the user declined', async () => {
    const { claude, exec, ask } = setup();
    claude.script([toolUse('power_action', { action: 'shutdown' })]);
    expect((await ask('shut down', { sessionId: 'd' })).status).toBe('awaiting_confirmation');
    claude.script((params) => {
      const r = (params.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0]!;
      expect(r.is_error).toBe(true);
      expect(String(r.content)).toContain('declined');
      return [text('No problem, staying on.')];
    });
    const res = await ask('no', { sessionId: 'd' });
    expect(res.reply).toBe('No problem, staying on.');
    expect(exec.commands().some((c) => /poweroff|shutdown/.test(c))).toBe(false);
  });

  it('accepts an explicit confirm flag (dashboard buttons / Shortcuts)', async () => {
    const { claude, exec, ask } = setup();
    claude.script([toolUse('run_command', { command: 'uptime' })], [text('Done.')]);
    await ask('uptime', { sessionId: 'e' });
    await ask('', { sessionId: 'e', confirm: true });
    expect(exec.commands()).toContain('bash -c uptime');
  });

  it('runs safe tools in the same batch even when a risky one is declined', async () => {
    const { claude, exec, ask } = setup();
    claude.script([toolUse('set_volume', { level: 20 }), toolUse('run_command', { command: 'rm x' })]);
    await ask('lower volume and delete x', { sessionId: 'f' });
    expect(exec.commands().some((c) => c.startsWith('wpctl set-volume'))).toBe(false); // nothing runs before the answer
    claude.script([text('Volume lowered; left x alone.')]);
    const res = await ask('no', { sessionId: 'f' });
    expect(res.actions.map((a) => [a.tool, a.ok])).toEqual([
      ['set_volume', true],
      ['run_command', false],
    ]);
    expect(exec.commands().some((c) => c.startsWith('bash'))).toBe(false);
  });

  it('treats an unrelated reply as "not confirmed" and passes it on', async () => {
    const { claude, exec, ask } = setup();
    claude.script([toolUse('run_command', { command: 'ls' })]);
    await ask('list files', { sessionId: 'g' });
    claude.script((params) => {
      const content = params.messages.at(-1)!.content as Anthropic.Beta.BetaContentBlockParam[];
      expect(content[0]!.type).toBe('tool_result');
      expect(content.some((b) => b.type === 'text' && b.text.includes('what time is it'))).toBe(true);
      return [text("It's noon. I didn't run the command.")];
    });
    await ask('what time is it', { sessionId: 'g' });
    expect(exec.commands().some((c) => c.startsWith('bash'))).toBe(false);
  });

  it('expires stale confirmations', async () => {
    const { claude, exec, ask } = setup({ config: { CONFIRM_TIMEOUT_SECONDS: '30' } });
    claude.script([toolUse('run_command', { command: 'ls' })], (params) => {
      const r = (params.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0]!;
      expect(String(r.content)).toContain('did not confirm in time');
      return [text('That request expired, so I skipped it.')];
    });
    await ask('list files', { sessionId: 'h' });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 });
    await ask('yes', { sessionId: 'h' });
    expect(exec.commands().some((c) => c.startsWith('bash'))).toBe(false);
  });
});

describe('agent: failures and offline mode', () => {
  it('falls back to quick commands when Claude is unreachable', async () => {
    const { claude, exec, ask } = setup();
    claude.script(new Anthropic.APIConnectionError({ message: 'offline' }));
    const res = await ask('set volume to 30');
    expect(res.handledBy).toBe('offline');
    expect(res.status).toBe('success');
    expect(exec.commands()).toContain('wpctl set-volume -l 1.0 @DEFAULT_AUDIO_SINK@ 30%');
  });

  it('explains the problem when offline and the command is not a quick one', async () => {
    const { claude, ask } = setup();
    claude.script(apiError(Anthropic.AuthenticationError, 401));
    const res = await ask('tell me a story');
    expect(res.status).toBe('error');
    expect(res.reply).toMatch(/sign in to Claude/);
  });

  it('works with no Claude credentials at all (quick commands only)', async () => {
    const { ask } = setup({ claude: null });
    expect((await ask('mute')).handledBy).toBe('offline');
    const res = await ask('how are you feeling');
    expect(res.status).toBe('error');
    expect(res.reply).toMatch(/ant auth login/);
  });

  it('repairs the conversation after a 400 and retries once', async () => {
    const { claude, ask } = setup();
    claude.script([text('hello')]);
    await ask('hi', { sessionId: 'r' });
    claude.script(apiError(Anthropic.BadRequestError, 400), (params) => {
      expect(params.messages).toHaveLength(1);
      return [text('Fresh start, what did you need?')];
    });
    const res = await ask('do the thing', { sessionId: 'r' });
    expect(res.reply).toBe('Fresh start, what did you need?');
  });

  it('handles refusal and max_tokens stop reasons', async () => {
    const { claude, ask } = setup();
    claude.script({ blocks: [], stop: 'refusal' }, { blocks: [text('Part one…')], stop: 'max_tokens' });
    const a = await ask('bad request', { sessionId: 'q1' });
    expect(a.status).toBe('error');
    expect(a.reply).toMatch(/not able to help/);
    const b = await ask('long essay', { sessionId: 'q2' });
    expect(b.reply).toBe('Part one…');
  });

  it('rotates the session when the context window is exceeded', async () => {
    const { claude, ask } = setup();
    claude.script({ blocks: [], stop: 'model_context_window_exceeded' }, [text('ok')]);
    const res = await ask('huge', { sessionId: 'w' });
    expect(res.reply).toMatch(/started fresh/);
    await ask('again', { sessionId: 'w' });
    expect(claude.requests[1]!.messages).toHaveLength(1);
  });

  it('records history and audit entries', async () => {
    const { claude, services, ask } = setup();
    claude.script([toolUse('set_volume', { change: -10 })], [text('Turned it down.')]);
    const res = await ask('quieter');
    const h = services.history.get(res.id)!;
    expect(h.command).toBe('quieter');
    expect(h.reply).toBe('Turned it down.');
    expect(services.history.auditLog(5)[0]).toMatchObject({ tool: 'set_volume', ok: true });
  });
});

describe('agent: missing credentials', () => {
  it('maps a CredentialsError to a sign-in hint and surfaces it in health', async () => {
    const { claude, services, ask } = setup();
    claude.script(new Anthropic.CredentialsError('Could not resolve authentication method.'), [text('Back online.')]);
    const res = await ask('tell me a joke');
    expect(res.reply).toMatch(/sign in to Claude/);
    expect(services.agent.llmProblem).toMatch(/ant auth login/);
    await ask('again');
    expect(services.agent.llmProblem).toBeNull();
  });
});

describe('agent: history stays valid after failures', () => {
  it('drops a failed first message so the next turn is clean', async () => {
    const { claude, ask } = setup();
    claude.script(new Anthropic.APIConnectionError({ message: 'down' }), [text('ok')]);
    await ask('tell me something', { sessionId: 'v1' });
    await ask('hello?', { sessionId: 'v1' });
    expect(claude.requests[1]!.messages).toHaveLength(1);
  });

  it('closes a turn whose tools already ran, keeping tool_use/tool_result pairs', async () => {
    const { claude, ask } = setup();
    claude.script([toolUse('get_audio_status', {})], new Anthropic.APIConnectionError({ message: 'down' }), [text('ok')]);
    const r = await ask('check audio then think', { sessionId: 'v2' });
    expect(r.status).toBe('error');
    expect(r.reply).toMatch(/But then I can't reach Claude/);
    await ask('still there?', { sessionId: 'v2' }); // validateConversation would throw on a broken history
    expect(claude.requests[2]!.messages.at(-2)!.role).toBe('assistant');
  });
});

describe('agent: startup connection check', () => {
  const build = (probe: () => Promise<unknown>) =>
    buildServices(testConfig(), { exec: new FakeExec(), createMessage: new FakeClaude().create, probe, scanApps: () => FAKE_APPS, environment: async () => ({}) });

  it('reports missing credentials', async () => {
    const s = build(async () => {
      throw new Anthropic.CredentialsError('no creds');
    });
    expect(await s.agent.checkConnection()).toMatch(/ant auth login/);
  });
  it('reports an unknown model', async () => {
    const s = build(async () => {
      throw apiError(Anthropic.NotFoundError, 404);
    });
    expect(await s.agent.checkConnection()).toMatch(/CLAUDE_MODEL/);
  });
  it('is quiet when offline or fine', async () => {
    expect(await build(async () => ({ id: 'claude-opus-5-5' })).agent.checkConnection()).toBeNull();
    expect(
      await build(async () => {
        throw new Anthropic.APIConnectionError({ message: 'offline' });
      }).agent.checkConnection(),
    ).toBeNull();
  });
});
