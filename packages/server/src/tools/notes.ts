import { z } from 'zod';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { runClaudeTask } from '../agent/claude-task.js';
import { REPO_ROOT } from '../config.js';
import { slugify } from './research.js';

const group = 'Notes';
const MAX_MS = 3 * 3600_000;

export function notesDir(ctx: Pick<ToolContext, 'config'>): string {
  return ctx.config.NOTES_DIR || join(homedir(), 'Documents', 'JARVIS', 'Recordings');
}

/** Flag file the desktop buddy watches to show its REC dot. */
export function recordingFlag(): string {
  return join(process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 1000}`, 'jarvis', 'recording');
}

export interface RecordingHandle {
  stop: () => Promise<void>;
}
export type Recorder = (wavPath: string) => RecordingHandle;

const pwRecorder: Recorder = (wavPath) => {
  const child = spawn('pw-record', ['--rate', '16000', '--channels', '1', '--format', 's16', wavPath], { stdio: 'ignore' });
  const exited = new Promise<void>((res) => child.on('close', () => res()));
  return {
    stop: async () => {
      child.kill('SIGINT'); // lets pw-record finish the WAV header
      await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
    },
  };
};

let recorder: Recorder = pwRecorder;
export function setRecorder(r: Recorder | null): void {
  recorder = r ?? pwRecorder;
}

interface Active {
  title: string;
  base: string;
  wav: string;
  startedAt: number;
  handle: RecordingHandle;
  timer: NodeJS.Timeout;
}
let active: Active | null = null;

const SUMMARY_SYSTEM = `You turn a raw lecture or meeting transcript into clear study notes in Markdown:
# <title>
**Summary:** 3-5 sentences.
## Key points (grouped by topic, with the important definitions, formulas, names and numbers)
## Action items / homework / deadlines (or "None mentioned")
## Questions to review (5 short self-test questions)
The transcript comes from speech recognition, so fix obvious mis-hearings from context. Reply with ONLY the notes.`;

function clock(ms: number): string {
  const min = Math.round(ms / 60_000);
  return min < 60 ? `${min} minute${min === 1 ? '' : 's'}` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Stops the recording, then transcribes and summarises it in the background. */
async function finish(ctx: ToolContext, rec: Active): Promise<string> {
  clearTimeout(rec.timer);
  active = null;
  await rec.handle.stop();
  rmSync(recordingFlag(), { force: true });
  const length = Date.now() - rec.startedAt;
  if (!existsSync(rec.wav) || statSync(rec.wav).size < 16_000) {
    rmSync(rec.wav, { force: true });
    throw new ToolError('The recording is empty; nothing was captured.');
  }
  const transcript = `${rec.base}.transcript.txt`;
  const notes = `${rec.base}.notes.md`;
  const python = join(REPO_ROOT, 'packages', 'voice', '.venv', 'bin', 'python');
  const script = join(REPO_ROOT, 'packages', 'voice', 'transcribe.py');
  const done = (async () => {
    await ctx.exec.run(python, [script, rec.wav, transcript, 'small.en'], { timeoutMs: 4 * 3600_000, maxOutput: 10_000 });
    if (ctx.exec.has('ffmpeg')) {
      const r = await ctx.exec.run('ffmpeg', ['-y', '-loglevel', 'error', '-i', rec.wav, '-c:a', 'libopus', '-b:a', '24k', `${rec.base}.opus`], { timeoutMs: 600_000, allowFail: true });
      if (r.code === 0) rmSync(rec.wav, { force: true });
    }
    const text = readFileSync(transcript, 'utf8');
    if (!text.trim()) return { ok: false, output: 'No speech was found in the recording.' };
    const r = await runClaudeTask(
      { prompt: `Title: ${rec.title}\n\nTranscript:\n${text.slice(0, 150_000)}`, systemPrompt: SUMMARY_SYSTEM, tools: [], cwd: notesDir(ctx), timeoutMs: 10 * 60_000, effort: 'medium' },
      ctx.config,
    );
    if (!r.ok || !r.text.trim()) return { ok: false, output: `Transcribed to ${transcript.replace(homedir(), '~')}, but the summary failed.` };
    writeFileSync(notes, `${r.text.trim()}\n`);
    return { ok: true, output: `Notes saved to ${notes.replace(homedir(), '~')}.` };
  })().catch((err: Error) => ({ ok: false, output: err.message }));
  ctx.jobs.track(`Your notes for ${rec.title}`, done);
  return `Stopped after ${clock(length)}. I'm transcribing it now on the laptop (roughly a third of the recording time) and will tell you when the notes are ready.`;
}

export const notesTools = [
  defineTool({
    name: 'start_recording',
    group,
    description:
      'Start recording a lecture or meeting with the microphone (audio stays on the laptop). Later stop_recording transcribes ' +
      'it and writes notes with a summary, key points and action items. Use for "take notes", "record this lecture".',
    input: z.object({ title: z.string().min(1).max(120).default('Recording') }),
    risk: 'safe',
    available: (ctx) => ctx.exec.has('pw-record'),
    async run({ title }, ctx) {
      if (active) return `Already recording "${active.title}" for ${clock(Date.now() - active.startedAt)}. Say "stop recording" when it's over.`;
      const dir = notesDir(ctx);
      mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const base = join(dir, `${stamp}-${slugify(title)}`);
      const wav = `${base}.wav`;
      const handle = recorder(wav);
      const rec: Active = {
        title,
        base,
        wav,
        startedAt: Date.now(),
        handle,
        timer: setTimeout(() => void finish(ctx, rec).catch(() => {}), MAX_MS),
      };
      rec.timer.unref?.();
      active = rec;
      try {
        mkdirSync(join(recordingFlag(), '..'), { recursive: true });
        writeFileSync(recordingFlag(), title);
      } catch {
        /* the REC dot is optional */
      }
      return `Recording "${title}". Say "stop recording" when it's over (it stops by itself after 3 hours).`;
    },
  }),

  defineTool({
    name: 'stop_recording',
    group,
    description: 'Stop the current recording, then transcribe it and write notes in the background (the user is told when they are ready).',
    input: z.object({}),
    risk: 'safe',
    async run(_input, ctx) {
      if (!active) throw new ToolError("I'm not recording anything.");
      return finish(ctx, active);
    },
  }),
];

/** For tests. */
export function recordingNow(): string | null {
  return active?.title ?? null;
}
