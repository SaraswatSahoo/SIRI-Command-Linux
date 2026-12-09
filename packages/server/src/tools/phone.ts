import { z } from 'zod';
import { existsSync } from 'node:fs';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { resolveHomePath } from './files.js';

const group = 'Phone';

/** The first reachable paired device (KDE Connect). */
async function phone(ctx: ToolContext): Promise<{ id: string; name: string }> {
  const r = await ctx.exec.run('kdeconnect-cli', ['--list-available', '--id-name-only'], { timeoutMs: 8000, allowFail: true });
  const line = r.stdout.split('\n').find((l) => l.trim());
  if (!line) {
    throw new ToolError(
      "Your phone isn't connected. Open the KDE Connect app on the phone (same Wi-Fi as the laptop) and make sure it's paired.",
    );
  }
  const [id, ...name] = line.trim().split(' ');
  return { id: id!, name: name.join(' ') || 'your phone' };
}

const available = ({ exec }: Pick<ToolContext, 'exec'>) => exec.has('kdeconnect-cli');

export const phoneTools = [
  defineTool({
    name: 'ring_phone',
    group,
    description: "Make the user's phone ring loudly so they can find it (KDE Connect).",
    input: z.object({}),
    risk: 'safe',
    available,
    async run(_i, ctx) {
      const p = await phone(ctx);
      await ctx.exec.run('kdeconnect-cli', ['-d', p.id, '--ring'], { timeoutMs: 8000 });
      return `Ringing ${p.name}.`;
    },
  }),

  defineTool({
    name: 'send_to_phone',
    group,
    description:
      "Send something from the laptop to the user's phone (KDE Connect): a file from the home folder, a link (opens on the phone), or text (lands on the phone's clipboard / share sheet).",
    input: z.object({
      file: z.string().max(500).optional(),
      url: z.string().url().max(2000).optional(),
      text: z.string().max(5000).optional(),
    }),
    risk: 'safe',
    available,
    async run({ file, url, text }, ctx) {
      const given = [file, url, text].filter((v) => v !== undefined).length;
      if (given !== 1) throw new ToolError('Give exactly one of file, url or text.');
      const p = await phone(ctx);
      if (file) {
        const path = resolveHomePath(file);
        if (!existsSync(path)) throw new ToolError(`There's no file at ${file}.`);
        await ctx.exec.run('kdeconnect-cli', ['-d', p.id, '--share', path], { timeoutMs: 30_000 });
        return `Sent ${file} to ${p.name}.`;
      }
      if (url) {
        await ctx.exec.run('kdeconnect-cli', ['-d', p.id, '--share', url], { timeoutMs: 15_000 });
        return `Sent the link to ${p.name}.`;
      }
      await ctx.exec.run('kdeconnect-cli', ['-d', p.id, '--share-text', text!], { timeoutMs: 15_000 });
      return `Sent the text to ${p.name}.`;
    },
  }),

  defineTool({
    name: 'phone_status',
    group,
    description: "Check whether the user's phone is connected and its battery level (KDE Connect).",
    input: z.object({}),
    risk: 'safe',
    available,
    async run(_i, ctx) {
      const p = await phone(ctx);
      let battery = '';
      if (ctx.exec.has('busctl')) {
        const path = `/modules/kdeconnect/devices/${p.id}/battery`;
        const [charge, charging] = await Promise.all(
          ['charge', 'isCharging'].map((prop) =>
            ctx.exec.run('busctl', ['--user', 'get-property', 'org.kde.kdeconnect', path, 'org.kde.kdeconnect.device.battery', prop], { timeoutMs: 5000, allowFail: true }),
          ),
        );
        const pct = /(-?\d+)\s*$/.exec(charge!.stdout.trim())?.[1];
        if (pct && Number(pct) >= 0) battery = `, battery ${pct}%${/true/.test(charging!.stdout) ? ' and charging' : ''}`;
      }
      return `${p.name} is connected${battery}.`;
    },
  }),
];
