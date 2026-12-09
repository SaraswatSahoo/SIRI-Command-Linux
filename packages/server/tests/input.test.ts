/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hyprland, legacyDispatch, luaDispatch, luaString } from '../src/desktop/hyprland.js';
import { inputTools, parseShortcut } from '../src/tools/input.js';
import { windowTools } from '../src/tools/windows.js';
import { ToolRegistry, ALL_TOOLS } from '../src/tools/registry.js';
import { testConfig } from '../src/config.js';
import { FakeExec } from './helpers.js';

const TERM = { address: '0xaaa', class: 'kitty', initialClass: 'kitty', title: 'zsh', workspace: { id: 1, name: '1' }, focusHistoryID: 1, pid: -1, fullscreen: 0 };
const CHROME = { address: '0xbbb', class: 'google-chrome', initialClass: 'google-chrome', title: 'Dashboard', workspace: { id: 2, name: '2' }, focusHistoryID: 0, pid: -1, fullscreen: 0 };

/** A fake Hyprland that tracks focus, speaking either dispatch syntax. */
function desktop(lua: boolean, clipboard = 'old clip') {
  let active = CHROME.address;
  let clip = clipboard;
  const exec = new FakeExec()
    .on('hyprctl', (args) => {
      if (args[0] === '-j' && args[1] === 'clients') return JSON.stringify([TERM, CHROME]);
      if (args[0] === '-j' && args[1] === 'activewindow') return JSON.stringify([TERM, CHROME].find((c) => c.address === active));
      if (args[0] === 'dispatch') {
        const cmd = args.slice(1).join(' ');
        if (cmd === 'hl.dsp.no_op()') return lua ? 'ok' : 'Invalid dispatcher';
        if (lua !== cmd.startsWith('hl.')) return 'error: wrong syntax';
        const m = /address:(0x[0-9a-f]+)/.exec(cmd);
        if (/focus/.test(cmd) && m) active = m[1]!;
        return 'ok';
      }
      return '';
    })
    .on('wl-paste', (args) => (args[0] === '--list-types' ? 'text/plain;charset=utf-8\ntext/plain' : clip))
    .on('wl-copy', (args) => {
      clip = args[1]!;
      return '';
    });
  const reg = new ToolRegistry([...inputTools, ...windowTools] as any, { config: testConfig(), exec });
  const ctx = { exec, config: testConfig() } as any;
  return { exec, reg, ctx, clip: () => clip, active: () => active };
}

beforeEach(() => Hyprland.resetSyntaxCache());

describe('typing and keys', () => {
  it('types into a named terminal: clipboard set before focus, terminal paste shortcut, Enter, clipboard restored', async () => {
    const d = desktop(true);
    const r = await d.reg.execute('type_text', { text: 'ls -la', window: 'terminal', press_enter: true }, d.ctx);
    expect(r.ok).toBe(true);
    const cmds = d.exec.commands();
    const copy = cmds.indexOf('wl-copy -- ls -la');
    const focus = cmds.findIndex((c) => c.includes('hl.dsp.focus') && c.includes('0xaaa'));
    expect(copy).toBeGreaterThan(-1);
    expect(copy).toBeLessThan(focus);
    expect(cmds.some((c) => c.includes('send_shortcut({ mods = "CTRL SHIFT", key = "v"'))).toBe(true);
    expect(cmds.some((c) => c.includes('send_shortcut({ mods = "", key = "Return"'))).toBe(true);
    expect(d.clip()).toBe('old clip');
    expect(d.active()).toBe('0xaaa');
  });

  it('uses ctrl+v outside terminals and the legacy syntax on older Hyprland', async () => {
    const d = desktop(false);
    const r = await d.reg.execute('type_text', { text: 'hello' }, d.ctx);
    expect(r.ok).toBe(true);
    expect(d.exec.commands()).toContain('hyprctl dispatch sendshortcut CTRL,v,address:0xbbb');
  });

  it('presses shortcuts and copies a terminal selection without sending ctrl+c', async () => {
    const d = desktop(true);
    expect((await d.reg.execute('press_keys', { keys: 'ctrl+shift+t', window: 'kitty', times: 2 }, d.ctx)).ok).toBe(true);
    expect(d.exec.commands().filter((c) => c.includes('mods = "CTRL SHIFT", key = "t"'))).toHaveLength(2);
    await d.reg.execute('copy_selection', { window: 'terminal' }, d.ctx);
    const sent = d.exec.commands().filter((c) => c.includes('key = "c"'));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('mods = "CTRL SHIFT"');
  });

  it('parses shortcuts and rejects unknown keys', () => {
    expect(parseShortcut('ctrl+shift+t')).toEqual({ mods: 'CTRL SHIFT', key: 't' });
    expect(parseShortcut('Enter')).toEqual({ mods: '', key: 'Return' });
    expect(parseShortcut('super + f5')).toEqual({ mods: 'SUPER', key: 'F5' });
    expect(() => parseShortcut('ctrl+banana')).toThrow(/Unknown key/);
    expect(() => parseShortcut('hyper+a')).toThrow(/Unknown modifier/);
  });

  it('asks before typing a dangerous command with Enter (minimal mode), not before ordinary typing', () => {
    const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig({ CONFIRM_LEVEL: 'minimal' }), exec: new FakeExec() });
    const rc = { routines: { findByName: () => null } } as any;
    expect(reg.riskOf('type_text', { text: 'ls -la', press_enter: true }, rc)).toBe('safe');
    expect(reg.riskOf('type_text', { text: 'rm -rf ~/build' }, rc)).toBe('safe');
    expect(reg.riskOf('type_text', { text: 'rm -rf ~/build', press_enter: true }, rc)).toBe('confirm');
  });
});

describe('Hyprland dispatch syntax', () => {
  it('writes Lua and legacy forms with safe quoting', () => {
    expect(luaString('a"b\\c\n5')).toBe('"a\\"b\\\\c\\0105"');
    expect(luaDispatch({ kind: 'move_to_workspace', address: '0x1', workspace: 3, follow: false })).toBe(
      'hl.dsp.window.move({ workspace = 3, follow = false, window = "address:0x1" })',
    );
    expect(legacyDispatch({ kind: 'move_to_workspace', address: '0x1', workspace: 3, follow: false })).toEqual(['movetoworkspacesilent', '3,address:0x1']);
  });

  it('switches workspaces and focuses windows on Lua Hyprland', async () => {
    const d = desktop(true);
    expect((await d.reg.execute('switch_workspace', { workspace: 4 }, d.ctx)).ok).toBe(true);
    expect(d.exec.commands()).toContain('hyprctl dispatch hl.dsp.focus({ workspace = 4 })');
    expect((await d.reg.execute('focus_window', { query: 'kitty' }, d.ctx)).ok).toBe(true);
    expect(d.active()).toBe('0xaaa');
  });

  it('refuses malformed window addresses', async () => {
    await expect(new Hyprland(new FakeExec().on('hyprctl', () => 'ok')).act({ kind: 'focus_window', address: '0x1" }) hl.dsp.exit() --' })).rejects.toThrow(/Invalid window address/);
  });
});

describe('commands in a visible terminal', () => {
  it('opens the command in a new terminal window and returns its output and exit code', async () => {
    const { readFileSync, writeFileSync } = await import('node:fs');
    const { dirname, join } = await import('node:path');
    let launched: string[] = [];
    const exec = new FakeExec().on('kitty', (args) => {
      launched = args;
      // Stand-in for the terminal: "run" the wrapper's command and write what script(1) would.
      const wrapper = args[args.length - 1]!;
      const dir = dirname(wrapper);
      const cmd = readFileSync(join(dir, 'command.sh'), 'utf8');
      writeFileSync(join(dir, 'output.log'), `Script started on x\n\x1b[32mran:\x1b[0m ${cmd.trim()}\r\nprogress 10%\rprogress 100%\r\n`);
      writeFileSync(join(dir, 'status'), '3\n');
      return '';
    });
    const config = testConfig({ COMMAND_WINDOW: 'terminal' });
    const reg = new ToolRegistry(ALL_TOOLS, { config, exec });
    const r = await reg.execute('run_command', { command: 'make build', timeout_seconds: 5 }, { exec, config } as any);
    expect(r.ok).toBe(true);
    expect(launched.slice(0, 3)).toEqual(['--title', 'JARVIS: make build', '--']);
    expect(r.output.text).toContain('Exit code 3');
    expect(r.output.text).toContain('ran: make build\nprogress 100%');
    expect(r.output.text).not.toContain('\x1b');
    // Finished runs clean up after themselves.
    expect(() => readFileSync(launched[launched.length - 1]!)).toThrow();
  });

  it('reports a still-running command without killing it', async () => {
    const exec = new FakeExec().on('kitty', () => '');
    const config = testConfig({ COMMAND_WINDOW: 'terminal' });
    const reg = new ToolRegistry(ALL_TOOLS, { config, exec });
    const tracked: string[] = [];
    const jobs = { track: (title: string) => tracked.push(title) };
    const r = await reg.execute('run_command', { command: 'cd ~/app && npm run dev', timeout_seconds: 1 }, { exec, config, jobs } as any);
    expect(r.output.text).toMatch(/still running after 1s/);
    expect(tracked).toEqual(['The npm run dev command']);
  });

  it('runs hidden in background mode and treats sudo as needing approval', async () => {
    const exec = new FakeExec().on('kitty', () => '').on('bash', () => 'hi');
    const config = testConfig({ COMMAND_WINDOW: 'background', CONFIRM_LEVEL: 'minimal' });
    const reg = new ToolRegistry(ALL_TOOLS, { config, exec });
    await reg.execute('run_command', { command: 'echo hi' }, { exec, config } as any);
    expect(exec.commands()).toContain('bash -c echo hi');
    expect(exec.commands().some((c) => c.startsWith('kitty'))).toBe(false);
    expect(reg.riskOf('run_command', { command: 'sudo pacman -Syu' }, { routines: { findByName: () => null } } as any)).toBe('confirm');
  });
});

describe('browser safety', () => {
  it('asks only before consequential clicks and typing', async () => {
    const { CONSEQUENTIAL } = await import('../src/desktop/browser.js');
    for (const t of ['Buy now', 'Place order', 'Send', 'Post', 'Delete account', 'Submit application', 'Pay ₹499']) expect(CONSEQUENTIAL.test(t)).toBe(true);
    for (const t of ['About us', 'Search', 'Next page', 'Add filter', 'Read more', 'Sender details']) expect(CONSEQUENTIAL.test(t)).toBe(false);
    const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig({ CONFIRM_LEVEL: 'minimal' }), exec: new FakeExec().on('google-chrome-stable', () => '') });
    const rc = { routines: { findByName: () => null } } as any;
    expect(reg.riskOf('browser_click', { ref: 3, label: 'About us' }, rc)).toBe('safe');
    expect(reg.riskOf('browser_click', { ref: 4, label: 'Buy now' }, rc)).toBe('confirm');
    expect(reg.riskOf('browser_click', { ref: 4, label: 'Continue', consequential: true }, rc)).toBe('confirm');
    expect(reg.riskOf('browser_type', { ref: 1, text: 'mugs', submit: true }, rc)).toBe('safe');
    expect(reg.riskOf('browser_type', { ref: 1, text: 'hi Riya', submit: true, consequential: true }, rc)).toBe('confirm');
  });
});

describe('mouse coordinates', () => {
  it('maps screenshot pixels on scaled, side-by-side monitors to global layout coordinates', async () => {
    const { toGlobal, logicalSize } = await import('../src/tools/mouse.js');
    const edp = { name: 'eDP-1', x: 0, y: 0, width: 1920, height: 1080, scale: 1.5, focused: true };
    const hdmi = { name: 'HDMI-A-1', x: 1280, y: 0, width: 1920, height: 1080, scale: 1.5, focused: false };
    expect(logicalSize(edp)).toEqual({ width: 1280, height: 720 });
    expect(toGlobal(edp, 100, 50)).toEqual({ x: 100, y: 50 });
    expect(toGlobal(hdmi, 100, 50)).toEqual({ x: 1380, y: 50 });
    expect(() => toGlobal(edp, 1300, 10)).toThrow(/outside/);
    expect(logicalSize({ ...edp, transform: 1 })).toEqual({ width: 720, height: 1280 });
  });

  it('asks before consequential clicks only', () => {
    const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig({ CONFIRM_LEVEL: 'minimal' }), exec: new FakeExec().on('ydotool', () => '') });
    const rc = { routines: { findByName: () => null } } as any;
    expect(reg.riskOf('click', { x: 1, y: 1, label: 'File menu' }, rc)).toBe('safe');
    expect(reg.riskOf('click', { x: 1, y: 1, label: 'Send' }, rc)).toBe('confirm');
    expect(reg.riskOf('click', { x: 1, y: 1, label: 'OK', consequential: true }, rc)).toBe('confirm');
  });
});
