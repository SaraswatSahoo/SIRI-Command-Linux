import { z } from 'zod';
import { defineTool, ToolError, type ToolContext } from './types.js';

const group = 'Audio & media';

async function readVolume(ctx: ToolContext, device = '@DEFAULT_AUDIO_SINK@'): Promise<{ percent: number; muted: boolean }> {
  const r = await ctx.exec.run('wpctl', ['get-volume', device], { timeoutMs: 4000 });
  const m = r.stdout.match(/Volume:\s*([\d.]+)/);
  if (!m) throw new ToolError(`Couldn't read the volume (${r.stdout || 'no output'}).`);
  return { percent: Math.round(parseFloat(m[1]!) * 100), muted: /MUTED/.test(r.stdout) };
}

interface PactlSink {
  name: string;
  description: string;
}

async function listSinks(ctx: ToolContext): Promise<{ sinks: PactlSink[]; current: string }> {
  const [list, def] = await Promise.all([
    ctx.exec.run('pactl', ['-f', 'json', 'list', 'sinks'], { timeoutMs: 5000 }),
    ctx.exec.run('pactl', ['get-default-sink'], { timeoutMs: 5000 }),
  ]);
  let sinks: PactlSink[];
  try {
    sinks = (JSON.parse(list.stdout) as PactlSink[]).map((s) => ({ name: s.name, description: s.description }));
  } catch {
    throw new ToolError('Could not read audio outputs from pactl.');
  }
  return { sinks, current: def.stdout.trim() };
}

export const audioTools = [
  defineTool({
    name: 'get_audio_status',
    group,
    description: 'Current speaker volume and mute state, microphone mute state, and the available audio outputs.',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const [vol, mic, outputs] = await Promise.allSettled([
        readVolume(ctx),
        readVolume(ctx, '@DEFAULT_AUDIO_SOURCE@'),
        listSinks(ctx),
      ]);
      const lines: string[] = [];
      if (vol.status === 'fulfilled') lines.push(`Speaker volume ${vol.value.percent}%${vol.value.muted ? ' (muted)' : ''}.`);
      if (mic.status === 'fulfilled') lines.push(`Microphone ${mic.value.muted ? 'muted' : 'on'}.`);
      if (outputs.status === 'fulfilled') {
        lines.push(
          'Outputs: ' +
            outputs.value.sinks.map((s) => `${s.description}${s.name === outputs.value.current ? ' (active)' : ''}`).join('; '),
        );
      }
      if (!lines.length) throw new ToolError('Could not read audio status (is PipeWire running?).');
      return lines.join('\n');
    },
  }),

  defineTool({
    name: 'set_volume',
    group,
    description: 'Set the speaker volume to a level, or change it relatively. "a bit louder" ≈ change +10.',
    input: z
      .object({
        level: z.number().int().min(0).max(100).optional().describe('Absolute volume percent'),
        change: z.number().int().min(-100).max(100).optional().describe('Relative change in percent, e.g. 10 or -10'),
      })
      .refine((v) => (v.level === undefined) !== (v.change === undefined), 'Give exactly one of level or change.'),
    risk: 'safe',
    async run({ level, change }, ctx) {
      const arg = level !== undefined ? `${level}%` : `${Math.abs(change!)}%${change! >= 0 ? '+' : '-'}`;
      // -l 1.0 caps at 100% so "louder" can never blow out speakers.
      await ctx.exec.run('wpctl', ['set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', arg], { timeoutMs: 4000 });
      if (level !== undefined && level > 0) await ctx.exec.run('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', '0'], { timeoutMs: 4000 });
      const v = await readVolume(ctx);
      return `Volume is now ${v.percent}%${v.muted ? ' (muted)' : ''}.`;
    },
  }),

  defineTool({
    name: 'set_mute',
    group,
    description: 'Mute, unmute or toggle the speakers or the microphone.',
    input: z.object({
      device: z.enum(['speakers', 'microphone']).default('speakers'),
      state: z.enum(['mute', 'unmute', 'toggle']).default('toggle'),
    }),
    risk: 'safe',
    async run({ device, state }, ctx) {
      const target = device === 'speakers' ? '@DEFAULT_AUDIO_SINK@' : '@DEFAULT_AUDIO_SOURCE@';
      const value = state === 'mute' ? '1' : state === 'unmute' ? '0' : 'toggle';
      await ctx.exec.run('wpctl', ['set-mute', target, value], { timeoutMs: 4000 });
      const v = await readVolume(ctx, target);
      return `${device === 'speakers' ? 'Speakers' : 'Microphone'} ${v.muted ? 'muted' : 'unmuted'}.`;
    },
  }),

  defineTool({
    name: 'set_audio_output',
    group,
    description: 'Switch the default audio output (e.g. headphones, HDMI, a Bluetooth speaker) by name.',
    input: z.object({ name: z.string().min(1).max(100).describe('Words from the output name, e.g. "headphones" or "hdmi"') }),
    risk: 'safe',
    async run({ name }, ctx) {
      const { sinks } = await listSinks(ctx);
      const q = name.toLowerCase();
      const match =
        sinks.find((s) => s.description.toLowerCase() === q) ??
        sinks.find((s) => s.description.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
      if (!match) throw new ToolError(`No audio output matches "${name}". Available: ${sinks.map((s) => s.description).join('; ')}.`);
      await ctx.exec.run('pactl', ['set-default-sink', match.name], { timeoutMs: 5000 });
      return `Audio output switched to ${match.description}.`;
    },
  }),

  defineTool({
    name: 'media_control',
    group,
    description: 'Control whatever is playing (Spotify, browser videos, mpv…): play, pause, toggle, next, previous, stop.',
    input: z.object({ action: z.enum(['play', 'pause', 'toggle', 'next', 'previous', 'stop']) }),
    risk: 'safe',
    async run({ action }, ctx) {
      const cmd = action === 'toggle' ? 'play-pause' : action;
      const r = await ctx.exec.run('playerctl', [cmd], { timeoutMs: 5000, allowFail: true });
      if (r.code !== 0) {
        if (/No players found/i.test(r.stderr + r.stdout)) {
          // Pausing when nothing plays is already the desired state.
          if (action === 'pause' || action === 'stop') return 'Nothing is playing.';
          throw new ToolError('No media player is running.');
        }
        throw new ToolError(`Media control failed: ${r.stderr || r.stdout}`);
      }
      return `Media: ${action} done.`;
    },
  }),

  defineTool({
    name: 'media_status',
    group,
    description: 'What is playing right now (artist, title, player, playing/paused).',
    input: z.object({}),
    risk: 'safe',
    async run(_i, ctx) {
      const r = await ctx.exec.run(
        'playerctl',
        ['-a', 'metadata', '--format', '{{playerName}}|{{status}}|{{artist}}|{{title}}'],
        { timeoutMs: 5000, allowFail: true },
      );
      const lines = r.stdout.split('\n').filter((l) => l.includes('|'));
      if (!lines.length) return 'Nothing is playing.';
      return lines
        .map((l) => {
          const [player, status, artist, title] = l.split('|');
          return `${player}: ${status}${title ? ` - ${artist ? `${artist} - ` : ''}${title}` : ''}`;
        })
        .join('\n');
    },
  }),
];
