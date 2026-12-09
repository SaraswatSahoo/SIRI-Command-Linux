import { z } from 'zod';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { defineTool, ToolError } from './types.js';
import { sessionEnv } from '../desktop/exec.js';

export function voiceSocketPath(): string {
  return join(sessionEnv().XDG_RUNTIME_DIR ?? '/tmp', 'jarvis', 'voice.sock');
}

/** One request/response with the running voice client. */
export function voiceControl(command: string, path = voiceSocketPath()): Promise<string> {
  return new Promise((resolve, reject) => {
    const sock = createConnection(path);
    let out = '';
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new ToolError('The voice client did not answer.'));
    }, 8000);
    sock.on('connect', () => sock.write(`${command}\n`));
    sock.on('data', (d) => (out += d.toString()));
    sock.on('end', () => {
      clearTimeout(timer);
      resolve(out.trim());
    });
    sock.on('error', () => {
      clearTimeout(timer);
      reject(new ToolError("The voice client isn't running (systemctl --user start jarvis-voice)."));
    });
  });
}

const VOICE_HINT =
  'British: bm_george (default), bm_lewis, bm_daniel, bm_fable, bf_emma, bf_isabella, bf_alice, bf_lily. ' +
  'American: am_michael, am_adam, am_eric, am_liam, am_onyx, am_puck, af_heart, af_bella, af_nicole, af_sarah, af_sky, af_nova.';

export const voiceTools = [
  defineTool({
    name: 'voice_settings',
    group: 'Voice',
    description:
      "Change how JARVIS sounds or listens on the laptop: voice (the spoken voice; b=British, a=American, m=male, f=female; " +
      `${VOICE_HINT}), speed (0.6 slow to 1.6 fast; normal 1.05), mic ("mute" stops listening for the wake word, "unmute" resumes). ` +
      'With no arguments, reports the current settings.',
    input: z.object({
      voice: z.string().max(40).optional(),
      speed: z.number().min(0.6).max(1.6).optional(),
      mic: z.enum(['mute', 'unmute']).optional(),
    }),
    risk: 'safe',
    async run({ voice, speed, mic }) {
      const done: string[] = [];
      if (voice) {
        const r = await voiceControl(`voice ${voice}`);
        if (!r.startsWith('ok')) {
          const list = await voiceControl('voices');
          throw new ToolError(`There's no voice called ${voice}. Voices: ${list.replace(/^ok /, '')}`);
        }
        done.push(`voice is now ${voice}`);
      }
      if (speed !== undefined) {
        await voiceControl(`speed ${speed}`);
        done.push(`speed is now ${speed}`);
      }
      if (mic) {
        await voiceControl(mic);
        done.push(mic === 'mute' ? 'microphone muted (push-to-talk or "unmute" from Siri/dashboard to resume)' : 'listening again');
      }
      if (!done.length) return (await voiceControl('status')).replace(/^ok /, 'Current: ');
      return `Done: ${done.join(', ')}.`;
    },
  }),
];
