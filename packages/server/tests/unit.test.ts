import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, testConfig, ConfigError } from '../src/config.js';
import { classifyConfirmation, stripWakeWord, toSpeakable } from '../src/agent/text.js';
import { matchQuick } from '../src/agent/quick.js';
import { buildSystemPrompt, buildTurnContext } from '../src/agent/prompt.js';
import { normalizeUrl } from '../src/tools/web.js';
import { splitNmcli } from '../src/tools/network.js';
import { resolveHomePath } from '../src/tools/files.js';
import { parseDesktopEntry, rankApps, AppCatalog } from '../src/desktop/apps.js';
import { keyMatches, extractKey } from '../src/api/auth.js';
import { redactInput } from '../src/tools/registry.js';
import { FakeExec, FAKE_APPS } from './helpers.js';

describe('config', () => {
  const base = { SIRI_API_KEY: 'k'.repeat(32), DB_PATH: ':memory:' } as NodeJS.ProcessEnv;

  it('applies defaults', () => {
    const c = loadConfig(base);
    expect(c.CLAUDE_MODEL).toBe('claude-opus-5-5');
    expect(c.SERVER_PORT).toBe(7341);
    expect(c.ASSISTANT_NAME).toBe('JARVIS');
    expect(c.CLAUDE_FALLBACKS).toBe(true);
    expect(c.QUICK_COMMANDS).toBe('offline');
  });

  it('requires a strong API key', () => {
    expect(() => loadConfig({ DB_PATH: ':memory:' } as NodeJS.ProcessEnv)).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, SIRI_API_KEY: 'short' })).toThrow(/SIRI_API_KEY/);
    expect(() => loadConfig({ ...base, SIRI_API_KEY: 'your-secret-api-key-here-change-me' })).toThrow(ConfigError);
  });

  it('parses booleans and numbers from strings', () => {
    const c = loadConfig({ ...base, CLAUDE_WEB_SEARCH: 'false', SERVER_PORT: '4100', BATTERY_ALERTS: '0' });
    expect(c.CLAUDE_WEB_SEARCH).toBe(false);
    expect(c.BATTERY_ALERTS).toBe(false);
    expect(c.SERVER_PORT).toBe(4100);
  });

  it('resolves relative DB paths against the repo, keeps :memory:', () => {
    expect(loadConfig({ ...base, DB_PATH: 'data/x.db' }).DB_PATH).toMatch(/^\/.*data\/x\.db$/);
    expect(testConfig().DB_PATH).toBe(':memory:');
  });

  it('requires HASS_TOKEN with HASS_URL', () => {
    expect(() => loadConfig({ ...base, HASS_URL: 'http://ha.local:8123' })).toThrow(/HASS_TOKEN/);
  });
});

describe('confirmation answers', () => {
  it.each(['yes', 'Yes please', 'yeah go ahead', 'sure', 'OK', 'do it', 'Hey Jarvis, yes.', 'absolutely', 'confirm'])('"%s" is yes', (t) => {
    expect(classifyConfirmation(t)).toBe('yes');
  });
  it.each(['no', 'nope', "don't", 'cancel that', 'never mind', 'wait', 'stop', 'no thanks'])('"%s" is no', (t) => {
    expect(classifyConfirmation(t)).toBe('no');
  });
  it.each(['', 'what time is it', 'no, go ahead', 'yes but actually do not do it now', 'maybe later'])('"%s" is other', (t) => {
    expect(classifyConfirmation(t)).toBe('other');
  });
});

describe('speech text', () => {
  it('strips markdown for TTS', () => {
    const md = '## Result\n**Done.** Here is `code` and a [link](https://x.com).\n- one\n- two\n1. three';
    expect(toSpeakable(md)).toBe('Result\nDone. Here is code and a link.\none\ntwo\nthree');
  });
  it('keeps normal punctuation and asterisks in math', () => {
    expect(toSpeakable('It is 3 * 4 = 12.')).toBe('It is 3 * 4 = 12.');
  });
  it('strips the wake word', () => {
    expect(stripWakeWord('Hey Jarvis, open firefox', 'JARVIS')).toBe('open firefox');
    expect(stripWakeWord('jarvis what time is it', 'JARVIS')).toBe('what time is it');
    expect(stripWakeWord('Jarvis', 'JARVIS')).toBe('Jarvis');
    expect(stripWakeWord('tell jarvis hi', 'JARVIS')).toBe('tell jarvis hi');
  });
});

describe('quick offline commands', () => {
  const tool = (t: string) => {
    const r = matchQuick(t);
    return r?.kind === 'tool' ? r.calls[0] : r;
  };
  it('volume', () => {
    expect(tool('set volume to 40')).toEqual({ tool: 'set_volume', input: { level: 40 } });
    expect(tool('Volume fifty percent')).toEqual({ tool: 'set_volume', input: { level: 50 } });
    expect(tool('turn it up')).toEqual({ tool: 'set_volume', input: { change: 10 } });
    expect(tool('mute')).toEqual({ tool: 'set_mute', input: { device: 'speakers', state: 'mute' } });
    expect(tool('unmute')).toEqual({ tool: 'set_mute', input: { device: 'speakers', state: 'unmute' } });
    expect(tool('volume to 400')).toBeNull();
  });
  it('media, apps, lock', () => {
    expect(tool('next song')).toEqual({ tool: 'media_control', input: { action: 'next' } });
    expect(tool('pause')).toEqual({ tool: 'media_control', input: { action: 'pause' } });
    expect(tool('play lofi beats')).toEqual({ tool: 'play_on_youtube', input: { query: 'lofi beats' } });
    expect(tool('open firefox')).toEqual({ tool: 'launch_app', input: { name: 'firefox' } });
    expect(tool('open github.com')).toEqual({ tool: 'open_url', input: { url: 'github.com' } });
    expect(tool('lock my screen')).toEqual({ tool: 'power_action', input: { action: 'lock' } });
    expect(tool('go to workspace 3')).toEqual({ tool: 'switch_workspace', input: { workspace: 3 } });
  });
  it('never maps dangerous actions', () => {
    for (const t of ['shut down', 'shutdown the computer', 'reboot', 'delete my files', 'install firefox', 'rm -rf']) {
      const r = matchQuick(t);
      if (r?.kind === 'tool') expect(['launch_app', 'search_in_browser']).not.toContain('power_action');
      expect(r?.kind === 'tool' ? r.calls.map((c) => c.tool) : []).not.toContain('power_action');
      expect(r?.kind === 'tool' ? r.calls.map((c) => c.tool) : []).not.toContain('run_command');
    }
  });
  it('answers time and date locally', () => {
    const r = matchQuick('what time is it', new Date(2026, 11, 7, 18, 5));
    expect(r).toEqual({ kind: 'reply', text: "It's 6:05 PM." });
  });
  it('returns null for conversation', () => {
    expect(matchQuick("I'm feeling a bit down today")).toBeNull();
    expect(matchQuick('tell me a joke')).toBeNull();
  });
});

describe('prompts', () => {
  it('system prompt is stable and mentions persona', () => {
    const c = testConfig();
    expect(buildSystemPrompt(c)).toBe(buildSystemPrompt(c));
    expect(buildSystemPrompt(c)).toContain('You are JARVIS');
    expect(buildSystemPrompt(c)).toContain('web_search');
    expect(buildSystemPrompt(testConfig({ CLAUDE_WEB_SEARCH: 'false' }))).not.toContain('use web_search');
  });
  it('turn context includes memories and time', () => {
    const ctx = buildTurnContext({
      now: new Date(2026, 11, 7, 9, 30),
      source: 'siri',
      memories: [{ id: 1, content: 'User likes lofi', category: 'preference', createdAt: '', updatedAt: '' }],
      battery: '40%, on battery',
    });
    expect(ctx).toMatch(/^<context>/);
    expect(ctx).toContain('#1 (preference) User likes lofi');
    expect(ctx).toContain('2026-12-07T09:30');
    expect(ctx).toContain('Siri');
  });
});

describe('web and network helpers', () => {
  it('normalizes URLs', () => {
    expect(normalizeUrl('github.com')).toBe('https://github.com/');
    expect(normalizeUrl('http://localhost:3000/x')).toBe('http://localhost:3000/x');
    expect(() => normalizeUrl('javascript:alert(1)')).toThrow();
    expect(() => normalizeUrl('file:///etc/passwd')).toThrow();
    expect(() => normalizeUrl('hello')).toThrow();
  });
  it('splits nmcli terse output with escapes', () => {
    expect(splitNmcli('yes:My\\:Wifi:80:WPA2')).toEqual(['yes', 'My:Wifi', '80', 'WPA2']);
    expect(splitNmcli('::')).toEqual(['', '', '']);
  });
});

describe('home path confinement', () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'jarvis-home-')));
  mkdirSync(join(home, 'Documents'));
  writeFileSync(join(home, 'Documents', 'a.txt'), 'hi');
  symlinkSync('/etc', join(home, 'escape'));

  it('resolves paths inside home', () => {
    expect(resolveHomePath('~/Documents/a.txt', home)).toBe(join(home, 'Documents', 'a.txt'));
    expect(resolveHomePath('Documents', home)).toBe(join(home, 'Documents'));
    expect(resolveHomePath('~/Documents/new/file.txt', home, false)).toBe(join(home, 'Documents', 'new', 'file.txt'));
  });
  it('rejects escapes', () => {
    expect(() => resolveHomePath('/etc/passwd', home)).toThrow(/home folder/);
    expect(() => resolveHomePath('~/../../etc/passwd', home)).toThrow();
    expect(() => resolveHomePath('~/escape/passwd', home)).toThrow(/home folder/);
    expect(() => resolveHomePath('~/escape/newfile', home, false)).toThrow(/home folder/);
    expect(() => resolveHomePath('~/missing.txt', home)).toThrow(/does not exist/);
  });
});

describe('desktop apps', () => {
  it('parses desktop entries', () => {
    const app = parseDesktopEntry(
      'code.desktop',
      '[Desktop Entry]\nName=Visual Studio Code\nGenericName=Text Editor\nExec=/usr/bin/code %F\nKeywords=vscode;editor;\nCategories=Development;IDE;\n[Desktop Action new]\nName=New Window\n',
    );
    expect(app).toMatchObject({ name: 'Visual Studio Code', binary: 'code', keywords: ['vscode', 'editor'], noDisplay: false });
  });
  it('rejects hidden, non-app and unsafe entries', () => {
    expect(parseDesktopEntry('x.desktop', '[Desktop Entry]\nName=X\nExec=x\nHidden=true\n')).toBeNull();
    expect(parseDesktopEntry('x.desktop', '[Desktop Entry]\nType=Link\nName=X\n')).toBeNull();
    expect(parseDesktopEntry('bad;rm -rf.desktop', '[Desktop Entry]\nName=X\nExec=x\n')).toBeNull();
  });
  it('ranks apps by everyday names', () => {
    expect(rankApps('vs code', FAKE_APPS)[0]?.app.id).toBe('code.desktop');
    expect(rankApps('vscode', FAKE_APPS)[0]?.app.id).toBe('code.desktop');
    expect(rankApps('firefox', FAKE_APPS)[0]?.app.id).toBe('firefox.desktop');
    expect(rankApps('files', FAKE_APPS)[0]?.app.id).toBe('org.gnome.Nautilus.desktop');
    expect(rankApps('nonexistent thing', FAKE_APPS)).toEqual([]);
  });
  it('resolves browser and terminal specially, launches via uwsm when active', async () => {
    const exec = new FakeExec().on('xdg-settings', () => 'firefox.desktop').on('uwsm', () => '');
    const cat = new AppCatalog(exec, () => FAKE_APPS);
    expect((await cat.resolve('browser')).app?.id).toBe('firefox.desktop');
    expect((await cat.resolve('terminal')).app?.id).toBe('kitty.desktop');
    expect((await cat.resolve('visual studio code')).app?.id).toBe('code.desktop');
    expect((await cat.resolve('zzzz')).app).toBeUndefined();
    await cat.launch(FAKE_APPS[0]!);
    expect(exec.commands()).toContain('uwsm app -t service -S both -- firefox.desktop');
  });
  it('falls back to hyprctl exec gtk-launch without uwsm', async () => {
    const exec = new FakeExec().on('hyprctl', () => 'ok');
    exec.available.delete('uwsm');
    const cat = new AppCatalog(exec, () => FAKE_APPS);
    await cat.launch(FAKE_APPS[1]!);
    expect(exec.commands()).toContain('hyprctl dispatch exec gtk-launch code.desktop');
  });
});

describe('auth helpers', () => {
  it('compares keys in constant time and rejects junk', () => {
    expect(keyMatches('abc', 'abc')).toBe(true);
    expect(keyMatches('abd', 'abc')).toBe(false);
    expect(keyMatches('', 'abc')).toBe(false);
    expect(keyMatches(undefined, 'abc')).toBe(false);
    expect(keyMatches(['abc'], 'abc')).toBe(false);
  });
  it('reads Bearer and X-API-Key headers', () => {
    expect(extractKey({ headers: { authorization: 'Bearer  xyz ' } })).toBe('xyz');
    expect(extractKey({ headers: { 'x-api-key': 'k1' } })).toBe('k1');
    expect(extractKey({ headers: {} })).toBeUndefined();
  });
  it('redacts secrets in logged inputs', () => {
    expect(redactInput({ password: 'p', ssid: 'home', token: 't', text: 'x'.repeat(400) })).toMatchObject({ password: '[redacted]', ssid: 'home', token: '[redacted]' });
  });
});
