import { z } from 'zod';
import { readFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { Hyprland, type HyprMonitor } from '../desktop/hyprland.js';
import { CONSEQUENTIAL } from '../desktop/browser.js';

const group = 'Mouse & screen';

/** Size of a monitor in layout (logical) pixels, which is also the screenshot size we hand out. */
export function logicalSize(m: HyprMonitor): { width: number; height: number } {
  const rotated = (m.transform ?? 0) % 2 === 1;
  const w = Math.round((rotated ? m.height : m.width) / m.scale);
  const h = Math.round((rotated ? m.width : m.height) / m.scale);
  return { width: w, height: h };
}

async function monitorFor(hypr: Hyprland, name?: string): Promise<HyprMonitor> {
  const all = await hypr.monitors();
  const m = name ? all.find((x) => x.name.toLowerCase() === name.toLowerCase()) : (all.find((x) => x.focused) ?? all[0]);
  if (!m) throw new ToolError(name ? `No monitor called ${name}. Monitors: ${all.map((x) => x.name).join(', ')}.` : 'No monitor found.');
  return m;
}

/** Screenshot pixel (x, y) on a monitor → global layout coordinates. */
export function toGlobal(m: HyprMonitor, x: number, y: number): { x: number; y: number } {
  const { width, height } = logicalSize(m);
  if (x < 0 || y < 0 || x >= width || y >= height) throw new ToolError(`(${x}, ${y}) is outside the ${width}×${height} screenshot of ${m.name}.`);
  return { x: m.x + x, y: m.y + y };
}

async function ydotool(ctx: ToolContext, args: string[]): Promise<void> {
  const r = await ctx.exec.run('ydotool', args, { timeoutMs: 5000, allowFail: true });
  if (r.code !== 0) {
    throw new ToolError(
      /socket|connect|ydotoold/i.test(r.stderr + r.stdout)
        ? 'Mouse clicks need the ydotoold service running (systemctl --user enable --now ydotool).'
        : `Mouse input failed: ${(r.stderr || r.stdout).trim().slice(0, 200)}`,
    );
  }
}

const BUTTONS = { left: '0', right: '1', middle: '2' } as const;

const point = {
  x: z.number().int().min(0).max(20_000),
  y: z.number().int().min(0).max(20_000),
  monitor: z.string().max(40).optional().describe('monitor name from computer_look; default the focused monitor'),
};

const consequential = {
  label: z.string().max(120).default('').describe('what you are clicking, e.g. "Send button"'),
  consequential: z.boolean().default(false).describe('true if this click sends, buys, pays, deletes, posts or submits something'),
};

export const mouseTools = [
  defineTool({
    name: 'computer_look',
    group,
    description:
      'Screenshot a monitor for operating apps with the mouse. Image pixels are exactly the coordinates click/scroll/drag take ' +
      '(pass the same monitor). Look again after acting to check the result. Prefer keyboard, typing and browser tools when they can do the job.',
    input: z.object({ monitor: z.string().max(40).optional() }),
    risk: 'safe',
    available: ({ exec }) => exec.has('hyprctl') && exec.has('grim'),
    async run({ monitor }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      const m = await monitorFor(hypr, monitor);
      const { width, height } = logicalSize(m);
      const file = join(tmpdir(), `jarvis-look-${randomUUID()}.jpg`);
      try {
        await ctx.exec.run('grim', ['-t', 'jpeg', '-q', '75', '-s', String(1 / m.scale), '-o', m.name, file], { timeoutMs: 10_000 });
        const base64 = readFileSync(file).toString('base64');
        const c = await hypr.cursor().catch(() => null);
        const inside = c && c.x >= m.x && c.y >= m.y && c.x < m.x + width && c.y < m.y + height;
        const all = (await hypr.monitors()).map((x) => x.name).join(', ');
        return {
          text: `Monitor ${m.name}, ${width}×${height} (other monitors: ${all}).${inside ? ` Mouse at (${c!.x - m.x}, ${c!.y - m.y}).` : ''}`,
          images: [{ mediaType: 'image/jpeg', base64 }],
        };
      } finally {
        rmSync(file, { force: true });
      }
    },
  }),

  defineTool({
    name: 'click',
    group,
    description:
      'Click at a point from the last computer_look screenshot. button: left/right/middle; double for double-click. ' +
      'Set consequential=true (with a label) for clicks that send, buy, pay, delete, post or submit; the user is asked first.',
    input: z.object({ ...point, button: z.enum(['left', 'right', 'middle']).default('left'), double: z.boolean().default(false), ...consequential }),
    risk: (i) => (i.consequential || CONSEQUENTIAL.test(i.label) ? 'confirm' : 'safe'),
    describe: (i) => `click ${i.label ? `"${i.label}"` : `at ${i.x}, ${i.y}`}`,
    available: ({ exec }) => exec.has('hyprctl') && exec.has('ydotool'),
    async run({ x, y, monitor, button, double, label }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      const g = toGlobal(await monitorFor(hypr, monitor), x, y);
      await hypr.act({ kind: 'cursor_move', x: g.x, y: g.y });
      await new Promise((r) => setTimeout(r, 60));
      const code = `0xC${BUTTONS[button]}`;
      await ydotool(ctx, double ? ['click', '--repeat', '2', '--next-delay', '60', code] : ['click', code]);
      await new Promise((r) => setTimeout(r, 250));
      return `${double ? 'Double-clicked' : button === 'left' ? 'Clicked' : `${button[0]!.toUpperCase()}${button.slice(1)}-clicked`} ${label ? `"${label}"` : `at (${x}, ${y})`}. Look again to check the result.`;
    },
  }),

  defineTool({
    name: 'scroll',
    group,
    description: 'Scroll the mouse wheel, at a point from computer_look (or where the mouse is). amount is in wheel notches (3 is about a third of a page).',
    input: z.object({
      direction: z.enum(['up', 'down', 'left', 'right']),
      amount: z.number().int().min(1).max(30).default(3),
      x: z.number().int().min(0).max(20_000).optional(),
      y: z.number().int().min(0).max(20_000).optional(),
      monitor: point.monitor,
    }),
    risk: 'safe',
    available: ({ exec }) => exec.has('hyprctl') && exec.has('ydotool'),
    async run({ direction, amount, x, y, monitor }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      if (x !== undefined && y !== undefined) {
        const g = toGlobal(await monitorFor(hypr, monitor), x, y);
        await hypr.act({ kind: 'cursor_move', x: g.x, y: g.y });
        await new Promise((r) => setTimeout(r, 60));
      }
      const n = String(direction === 'up' || direction === 'left' ? amount : -amount);
      const vertical = direction === 'up' || direction === 'down';
      await ydotool(ctx, ['mousemove', '--wheel', '-x', vertical ? '0' : n, '-y', vertical ? n : '0']);
      return `Scrolled ${direction} ${amount}.`;
    },
  }),

  defineTool({
    name: 'drag',
    group,
    description: 'Drag with the left button from one point to another (screenshot coordinates from computer_look), e.g. to move a file or a slider.',
    input: z.object({
      from_x: point.x,
      from_y: point.y,
      to_x: point.x,
      to_y: point.y,
      monitor: point.monitor,
      ...consequential,
    }),
    risk: (i) => (i.consequential ? 'confirm' : 'safe'),
    describe: (i) => `drag ${i.label ? `"${i.label}"` : 'on screen'}`,
    available: ({ exec }) => exec.has('hyprctl') && exec.has('ydotool'),
    async run({ from_x, from_y, to_x, to_y, monitor }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      const m = await monitorFor(hypr, monitor);
      const a = toGlobal(m, from_x, from_y);
      const b = toGlobal(m, to_x, to_y);
      await hypr.act({ kind: 'cursor_move', x: a.x, y: a.y });
      await new Promise((r) => setTimeout(r, 80));
      await ydotool(ctx, ['click', '0x40']); // left down
      try {
        for (let i = 1; i <= 8; i++) {
          await hypr.act({ kind: 'cursor_move', x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 });
          await new Promise((r) => setTimeout(r, 25));
        }
      } finally {
        await ydotool(ctx, ['click', '0x80']); // always release the button
      }
      return `Dragged from (${from_x}, ${from_y}) to (${to_x}, ${to_y}).`;
    },
  }),
];
