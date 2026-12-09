import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { Hyprland, describeWindow, type HyprClient } from '../desktop/hyprland.js';

const group = 'Typing & keys';

const TERMINAL_CLASSES = [
  'kitty',
  'alacritty',
  'foot',
  'wezterm',
  'ghostty',
  'konsole',
  'gnome-terminal',
  'org.gnome.console',
  'kgx',
  'ptyxis',
  'xterm',
  'urxvt',
  'st-256color',
  'terminator',
  'tilix',
  'blackbox',
  'warp',
  'rio',
  'contour',
];

/** The program behind a window (from /proc), so renamed window classes still count. */
function programOf(pid: number | undefined): string {
  if (!pid || pid <= 0) return '';
  try {
    return readFileSync(`/proc/${pid}/comm`, 'utf8').trim().toLowerCase();
  } catch {
    return '';
  }
}

export function isTerminal(c: Pick<HyprClient, 'class' | 'initialClass'> & { pid?: number }): boolean {
  const names = `${c.class} ${c.initialClass} ${programOf(c.pid)}`.toLowerCase();
  return TERMINAL_CLASSES.some((t) => names.includes(t)) || /\bst\b|term/.test(names);
}

const MODS: Record<string, string> = {
  ctrl: 'CTRL',
  control: 'CTRL',
  shift: 'SHIFT',
  alt: 'ALT',
  option: 'ALT',
  super: 'SUPER',
  win: 'SUPER',
  windows: 'SUPER',
  meta: 'SUPER',
  cmd: 'SUPER',
};

const KEYS: Record<string, string> = {
  enter: 'Return',
  return: 'Return',
  esc: 'Escape',
  escape: 'Escape',
  tab: 'Tab',
  backspace: 'BackSpace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  space: 'space',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'Page_Up',
  pagedown: 'Page_Down',
  plus: 'plus',
  minus: 'minus',
  slash: 'slash',
  comma: 'comma',
  period: 'period',
  dot: 'period',
};

/** "ctrl+shift+t" → { mods: "CTRL SHIFT", key: "t" }. Throws on anything unknown. */
export function parseShortcut(spec: string): { mods: string; key: string } {
  const parts = spec
    .toLowerCase()
    .split(/\s*\+\s*|\s+/)
    .filter(Boolean);
  if (!parts.length) throw new ToolError('No key given.');
  const keyName = parts.pop()!;
  const mods = parts.map((m) => {
    const mod = MODS[m];
    if (!mod) throw new ToolError(`Unknown modifier "${m}". Use ctrl, shift, alt or super.`);
    return mod;
  });
  let key: string;
  if (KEYS[keyName]) key = KEYS[keyName];
  else if (/^f([1-9]|1[0-2])$/.test(keyName)) key = keyName.toUpperCase();
  else if (/^[a-z0-9]$/.test(keyName)) key = keyName;
  else throw new ToolError(`Unknown key "${keyName}". Use a letter, digit, F1-F12, or a name like enter, esc, tab, up, backspace.`);
  return { mods: [...new Set(mods)].join(' '), key };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The window to act on: a described one (focused first), else the active window. */
/** The window to act on: the one described in `window`, else the focused window. */
async function target(ctx: ToolContext, window: string | undefined, opts: { beforeFocus?: () => Promise<void> } = {}): Promise<{ hypr: Hyprland; win: HyprClient }> {
  const hypr = new Hyprland(ctx.exec);
  if (!hypr.available()) throw new ToolError('Typing and key presses need Hyprland (hyprctl not found).');
  let win: HyprClient | undefined | null;
  if (window && window.trim()) {
    let matches = await hypr.findWindows(window);
    if (!matches.length && /terminal|console|shell|command line|cli/i.test(window)) {
      matches = (await hypr.clients()).filter(isTerminal).sort((a, b) => a.focusHistoryID - b.focusHistoryID);
    }
    win = matches[0];
    if (!win) throw new ToolError(`No open window matches "${window}".`);
  } else {
    win = await hypr.activeWindow();
    if (!win) throw new ToolError('No window is focused. Say which window to use.');
  }
  // Wayland apps pick up the clipboard when they gain focus, so set it before focusing.
  await opts.beforeFocus?.();
  if ((await hypr.activeWindow())?.address !== win.address) {
    await hypr.act({ kind: 'focus_window', address: win.address });
    for (let i = 0; i < 15; i++) {
      await sleep(60);
      if ((await hypr.activeWindow())?.address === win.address) break;
    }
    await sleep(150);
  }
  return { hypr, win };
}

async function send(hypr: Hyprland, win: HyprClient, mods: string, key: string): Promise<void> {
  await hypr.act({ kind: 'shortcut', mods, key, address: win.address });
}

function pasteKeys(win: HyprClient): [string, string] {
  const cls = `${win.class} ${win.initialClass}`.toLowerCase();
  if (/\bxterm\b|urxvt/.test(cls)) return ['SHIFT', 'Insert'];
  return isTerminal(win) ? ['CTRL SHIFT', 'v'] : ['CTRL', 'v'];
}

async function readClipboard(ctx: ToolContext): Promise<string | null> {
  const types = await ctx.exec.run('wl-paste', ['--list-types'], { timeoutMs: 3000, allowFail: true });
  if (types.code !== 0 || !/text\/plain|UTF8_STRING|^TEXT$/m.test(types.stdout)) return null;
  const r = await ctx.exec.run('wl-paste', ['--no-newline', '--type', 'text'], { timeoutMs: 3000, allowFail: true, maxOutput: 200_000 });
  return r.code === 0 ? r.stdout : null;
}

export const inputTools = [
  defineTool({
    name: 'type_text',
    group,
    description:
      'Type text into a window (the focused one, or the one named in "window", e.g. "terminal", "firefox", "code"). ' +
      'Use this whenever the user asks you to type, write, enter or fill in something in an app, including typing a command into their terminal. ' +
      'Set press_enter to submit it (run the command, send the message). Works with any characters.',
    input: z.object({
      text: z.string().min(1).max(20_000),
      window: z.string().max(100).optional(),
      press_enter: z.boolean().default(false),
    }),
    risk: (i) => (i.press_enter ? 'confirm' : 'safe'),
    describe: (i) => `type and run this: ${i.text.slice(0, 200)}`,
    available: ({ exec }) => exec.has('hyprctl') && exec.has('wl-copy'),
    async run({ text, window, press_enter }, ctx) {
      let previous: string | null = null;
      const { hypr, win } = await target(ctx, window, {
        beforeFocus: async () => {
          previous = await readClipboard(ctx);
          await ctx.exec.launch('wl-copy', ['--', text]);
          await sleep(150);
        },
      });
      const [mods, key] = pasteKeys(win);
      await send(hypr, win, mods, key);
      if (press_enter) {
        await sleep(120);
        await send(hypr, win, '', 'Return');
      }
      // Give the app time to read the clipboard, then put back what the user had copied.
      await sleep(400);
      if (previous !== null && previous !== text) await ctx.exec.launch('wl-copy', ['--', previous]);
      return `Typed ${text.length} characters into ${describeWindow(win)}${press_enter ? ' and pressed Enter' : ''}.`;
    },
  }),

  defineTool({
    name: 'press_keys',
    group,
    description:
      'Press a key or keyboard shortcut in a window (focused, or named in "window"). Examples: "enter", "ctrl+c" (stop a running ' +
      'terminal command), "ctrl+shift+t" (new tab), "ctrl+l", "alt+tab", "up", "esc", "ctrl+s". times repeats it.',
    input: z.object({
      keys: z.string().min(1).max(60),
      window: z.string().max(100).optional(),
      times: z.number().int().min(1).max(30).default(1),
    }),
    risk: 'safe',
    available: ({ exec }) => exec.has('hyprctl'),
    async run({ keys, window, times }, ctx) {
      const { mods, key } = parseShortcut(keys);
      const { hypr, win } = await target(ctx, window);
      for (let n = 0; n < times; n++) {
        await send(hypr, win, mods, key);
        if (times > 1) await sleep(40);
      }
      return `Pressed ${keys}${times > 1 ? ` ${times} times` : ''} in ${describeWindow(win)}.`;
    },
  }),

  defineTool({
    name: 'copy_selection',
    group,
    description:
      'Copy what is selected in a window (focused, or named in "window") and return the copied text. Uses the right shortcut ' +
      'for terminals (ctrl+shift+c, so it never interrupts a running command). With select_all, selects everything first (not in terminals).',
    input: z.object({ window: z.string().max(100).optional(), select_all: z.boolean().default(false) }),
    risk: 'safe',
    available: ({ exec }) => exec.has('hyprctl') && exec.has('wl-paste'),
    async run({ window, select_all }, ctx) {
      const { hypr, win } = await target(ctx, window);
      const terminal = isTerminal(win);
      if (select_all && !terminal) {
        await send(hypr, win, 'CTRL', 'a');
        await sleep(80);
      }
      const before = await readClipboard(ctx);
      await send(hypr, win, terminal ? 'CTRL SHIFT' : 'CTRL', 'c');
      await sleep(250);
      const after = await readClipboard(ctx);
      if (after === null || (after === before && !select_all)) {
        return `Nothing new was copied from ${describeWindow(win)}; probably nothing is selected. The clipboard still has its previous contents.`;
      }
      const shown = after.length > 8000 ? `${after.slice(0, 8000)}\n…(truncated)` : after;
      return `Copied ${after.length} characters from ${describeWindow(win)}:\n${shown}`;
    },
  }),

  defineTool({
    name: 'paste_clipboard',
    group,
    description: 'Paste the clipboard into a window (focused, or named in "window"), using the right shortcut for terminals.',
    input: z.object({ window: z.string().max(100).optional(), press_enter: z.boolean().default(false) }),
    risk: (i) => (i.press_enter ? 'confirm' : 'safe'),
    describe: () => 'paste the clipboard and press Enter',
    available: ({ exec }) => exec.has('hyprctl'),
    async run({ window, press_enter }, ctx) {
      const { hypr, win } = await target(ctx, window);
      const [mods, key] = pasteKeys(win);
      await send(hypr, win, mods, key);
      if (press_enter) {
        await sleep(120);
        await send(hypr, win, '', 'Return');
      }
      return `Pasted into ${describeWindow(win)}${press_enter ? ' and pressed Enter' : ''}.`;
    },
  }),
];
