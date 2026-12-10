import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Services } from '../container.js';
import { requireApiKey } from './auth.js';
import { captureRegion } from '../tools/desktop.js';
import { Hyprland, describeWindow } from '../desktop/hyprland.js';
import { readBattery } from '../services/metrics.js';
import { createLogger } from '../logger.js';

const log = createLogger('phone');

export const SHARE_LIMIT = '200mb';

export function shareDir(home = homedir()): string {
  return join(home, 'Downloads', 'From iPhone');
}

/** A safe file name from what the phone sent: no folders, no control characters, no leading dots. */
export function safeFileName(raw: string | undefined): string {
  let name = raw ?? '';
  try {
    name = decodeURIComponent(name);
  } catch {
    /* keep as is */
  }
  name = basename(name.replace(/\\/g, '/'))
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(0, 180);
  return name || `shared-${new Date().toISOString().replace(/[:.]/g, '-')}`;
}

function freePath(dir: string, name: string): string {
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let p = join(dir, name);
  for (let i = 1; existsSync(p); i++) p = join(dir, `${stem} (${i})${ext}`);
  return p;
}

const URL_ONLY = /^https?:\/\/\S+$/i;

/**
 * Phone-facing extras (all need the API key):
 *   POST /api/share       share sheet → laptop: a link opens, text goes to the clipboard, a file is saved
 *   GET  /api/status      one spoken line about the laptop
 *   GET  /api/screenshot  JPEG of the screen
 */
export function phoneRouter(services: Services): Router {
  const r = Router();
  const auth = requireApiKey(services.config.SIRI_API_KEY);
  const { exec, notifier } = services;

  r.post('/share', auth, express.raw({ type: () => true, limit: SHARE_LIMIT }), (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const type = String(req.headers['content-type'] ?? '');
      const filename = req.headers['x-filename'] as string | undefined;
      let url: string | undefined;
      let text: string | undefined;
      let note = String(req.headers['x-note'] ?? '') || undefined;
      let what: string;

      if (!filename && /json/i.test(type)) {
        let data: { url?: string; text?: string; note?: string };
        try {
          data = JSON.parse(body.toString('utf8') || '{}');
        } catch {
          res.status(400).json({ status: 'error', reply: 'That was not valid JSON.' });
          return;
        }
        url = data.url?.trim();
        text = data.text;
        note = data.note || note;
      } else if (!filename && /^text\//i.test(type)) {
        text = body.toString('utf8');
      }
      if (!url && text && URL_ONLY.test(text.trim())) url = text.trim();

      if (url) {
        if (!/^https?:\/\//i.test(url)) {
          res.status(400).json({ status: 'error', reply: 'Only web links can be opened.' });
          return;
        }
        await exec.launch('xdg-open', [url]);
        what = `the link ${new URL(url).hostname}`;
        await notifier.notify(`Opened a link from your phone: ${new URL(url).hostname}.`, 'info', 'low');
      } else if (text !== undefined) {
        if (!text.trim()) {
          res.status(400).json({ status: 'error', reply: 'Nothing to share.' });
          return;
        }
        await exec.run('wl-copy', [], { input: text, timeoutMs: 5000 });
        what = 'the text you shared (it is on the clipboard)';
        await notifier.notify('Text from your phone is on the clipboard.', 'info', 'low');
      } else {
        if (!body.length) {
          res.status(400).json({ status: 'error', reply: 'Nothing to share.' });
          return;
        }
        const dir = services.config.SHARE_DIR || shareDir();
        mkdirSync(dir, { recursive: true });
        const path = freePath(dir, safeFileName(filename));
        writeFileSync(path, body, { mode: 0o644 });
        log.info({ path, bytes: body.length }, 'Saved a file from the phone');
        what = `the file ${path.replace(homedir(), '~')}`;
        await notifier.notify(`Saved ${basename(path)} from your phone in Downloads, From iPhone.`, 'info', 'low');
      }

      if (note) {
        const result = await services.commands.process({ command: `${note} (about ${what}, which I just shared from my phone)`, source: 'siri', sessionId: 'siri' });
        res.json({ status: result.status, reply: result.reply });
        return;
      }
      res.json({ status: 'success', reply: `Got it: ${what}.` });
    })().catch(next);
  });

  r.get('/status', auth, (_req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      const parts: string[] = [];
      const b = readBattery();
      if (b) parts.push(`Battery ${b.percent}%${b.charging ? ' and charging' : b.full ? ', full' : ''}.`);
      if (services.presence.away) parts.push('The laptop is locked or idle.');
      else {
        const hypr = new Hyprland(exec);
        const w = hypr.available() ? await hypr.activeWindow().catch(() => null) : null;
        if (w) parts.push(`On screen: ${describeWindow(w)}.`);
      }
      const running = services.jobs.list().filter((j) => j.status === 'running');
      if (running.length) parts.push(`Running: ${running.map((j) => j.title).slice(0, 3).join(', ')}.`);
      const last = services.history.list(1)[0];
      if (last) parts.push(`Last thing you asked: "${last.command.slice(0, 80)}".`);
      const reply = parts.join(' ') || 'All quiet.';
      res.json({ status: 'success', reply });
    })().catch(next);
  });

  r.get('/screenshot', auth, (_req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      if (services.presence.away) {
        res.status(409).json({ status: 'error', reply: 'The screen is locked.' });
        return;
      }
      const ctx = { exec } as Parameters<typeof captureRegion>[0];
      const { args } = await captureRegion(ctx, 'screen');
      const file = join(tmpdir(), `jarvis-phone-${randomUUID()}.jpg`);
      try {
        await exec.run('grim', ['-t', 'jpeg', '-q', '70', ...args, file], { timeoutMs: 10_000 });
        res.type('image/jpeg').send(readFileSync(file));
      } finally {
        rmSync(file, { force: true });
      }
    })().catch(next);
  });

  return r;
}
