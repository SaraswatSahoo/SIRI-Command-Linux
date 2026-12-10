/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clipboardTools, looksSecret, parseCliphist } from '../src/tools/clipboard.js';
import { applyTidy, categoryOf, describePlan, planTidy, undoTidy } from '../src/tools/tidy.js';
import { extractText } from '../src/tools/study.js';
import { terminalCwd } from '../src/tools/desktop.js';
import { ToolRegistry, ALL_TOOLS } from '../src/tools/registry.js';
import { testConfig } from '../src/config.js';
import { FakeExec } from './helpers.js';

const CLIPS = [
  '12\thttps://github.com/caliiber/caliiber-website/pull/42',
  '11\tGhp4$kLm9!zQx72#Vb',
  '10\t[[ binary data 120 KiB png 800x600 ]]',
  '9\tsk-ant-api03-abcdefghijklmnop',
  '8\tremember to buy milk',
].join('\n');

function clipCtx() {
  let clipboard = '';
  const exec = new FakeExec()
    .on('cliphist', (args, call) => (args[0] === 'list' ? CLIPS : `full text of: ${call.input?.split('\t')[1]?.trim()}`))
    .on('wl-copy', (_a, call) => {
      clipboard = call.input ?? '';
      return '';
    });
  const reg = new ToolRegistry(clipboardTools as any, { config: testConfig(), exec });
  return { reg, ctx: { exec, config: testConfig() } as any, clipboard: () => clipboard };
}

describe('clipboard history', () => {
  it('spots passwords and keys but not links, emails or sentences', () => {
    expect(looksSecret('Ghp4$kLm9!zQx72#Vb')).toBe(true);
    expect(looksSecret('sk-ant-api03-abcdefghijklmnop')).toBe(true);
    expect(looksSecret('https://example.com/a/b?c=1')).toBe(false);
    expect(looksSecret('someone@example.com')).toBe(false);
    expect(looksSecret('remember to buy milk')).toBe(false);
    expect(looksSecret('node_modules')).toBe(false);
    expect(parseCliphist(CLIPS).filter((e) => e.image)).toHaveLength(1);
  });

  it('lists recent text copies with secrets hidden', async () => {
    const c = clipCtx();
    const r = await c.reg.execute('clipboard_history', {}, c.ctx);
    expect(r.output.text).toContain('0. https://github.com/caliiber');
    expect(r.output.text).toContain('[hidden: looks like a password or key]');
    expect(r.output.text).not.toContain('Ghp4');
    expect(r.output.text).not.toContain('sk-ant');
    expect(r.output.text).not.toContain('binary data');
  });

  it('gets and restores entries by position or text, never secrets', async () => {
    const c = clipCtx();
    const got = await c.reg.execute('clipboard_get', { index: 0 }, c.ctx);
    expect(got.output.text).toContain('full text of: https://github.com/caliiber');
    expect((await c.reg.execute('clipboard_get', { index: 1 }, c.ctx)).ok).toBe(false);
    const restored = await c.reg.execute('clipboard_restore', { query: 'milk' }, c.ctx);
    expect(restored.ok).toBe(true);
    expect(c.clipboard()).toBe('full text of: remember to buy milk');
  });
});

describe('Downloads tidy-up', () => {
  function messy() {
    const dir = mkdtempSync(join(tmpdir(), 'jarvis-tidy-'));
    const old = Date.now() / 1000 - 3600;
    const put = (name: string, body: string | Buffer, mtime = old) => {
      writeFileSync(join(dir, name), body);
      utimesSync(join(dir, name), mtime, mtime);
    };
    put('notes.pdf', 'pdf-bytes');
    put('notes (copy).pdf', 'pdf-bytes'); // duplicate
    put('photo.JPG', 'jpg');
    put('setup.AppImage', 'bin');
    put('movie.mkv.part', 'partial');
    put('fresh.zip', 'zip', Date.now() / 1000); // just saved
    put('mystery.xyz', '???');
    mkdirSync(join(dir, 'Existing folder'));
    return dir;
  }

  it('sorts by type, finds duplicates, skips partial and fresh files', async () => {
    expect(categoryOf('a.PDF')).toBe('Documents');
    expect(categoryOf('a.appimage')).toBe('Installers');
    const dir = messy();
    const plan = await planTidy(dir);
    expect(plan.moves.map((m) => `${m.category}/${m.to.split('/').pop()}`).sort()).toEqual([
      'Documents/notes (copy).pdf',
      'Documents/notes.pdf',
      'Images/photo.JPG',
      'Installers/setup.AppImage',
    ]);
    expect(plan.duplicates).toEqual([[join(dir, 'notes.pdf'), join(dir, 'notes (copy).pdf')]]);
    expect(plan.skipped).toBe(2);
  });

  it('moves files, then undo puts every one back', async () => {
    const dir = messy();
    const logs = mkdtempSync(join(tmpdir(), 'jarvis-tidylog-'));
    const before = readdirSync(dir).sort();
    const { moved, plan: after } = applyTidy(await planTidy(dir), logs);
    expect(moved).toBe(4);
    // Duplicates are reported where they are now (this used to crash after moving).
    expect(after.duplicates[0]).toEqual([join(dir, 'Documents', 'notes.pdf'), join(dir, 'Documents', 'notes (copy).pdf')]);
    expect(describePlan(after)).toContain('1 set of duplicates (9 B wasted)');
    expect(existsSync(join(dir, 'Images', 'photo.JPG'))).toBe(true);
    expect(existsSync(join(dir, 'mystery.xyz'))).toBe(true);
    const { restored } = undoTidy(logs);
    expect(restored).toBe(4);
    expect(readdirSync(dir).filter((f) => !['Documents', 'Images', 'Installers'].includes(f)).sort()).toEqual(before);
    expect(() => undoTidy(logs)).toThrow(/no tidy-up to undo/);
  });

  it('asks before trashing files, even at the minimal confirmation level', () => {
    const reg = new ToolRegistry(ALL_TOOLS, { config: testConfig({ CONFIRM_LEVEL: 'minimal' }), exec: new FakeExec().on('gio', () => '') });
    expect(reg.riskOf('trash_files', { paths: ['~/Downloads/a.pdf'] }, { routines: {} as any })).toBe('confirm');
    expect(reg.riskOf('tidy_downloads', { apply: true }, { routines: {} as any })).toBe('safe');
  });
});

describe('study helper', () => {
  it('reads PDFs (with page ranges) and PowerPoint slides', async () => {
    const exec = new FakeExec()
      .on('pdfinfo', () => 'Title: OS\nPages:          42\n')
      .on('pdftotext', (args) => `text for pages ${args.includes('-f') ? `${args[args.indexOf('-f') + 1]}-${args[args.indexOf('-l') + 1]}` : 'all'}\f`)
      .on('unzip', (args) =>
        args[0] === '-Z1'
          ? 'ppt/slides/slide2.xml\nppt/slides/slide10.xml\nppt/slides/slide1.xml\nppt/media/x.png'
          : `<p:sld><a:p><a:t>Slide ${args[2]!.match(/\d+/)![0]} &amp; more</a:t></a:p></p:sld>`,
      );
    const ctx = { exec } as any;
    const pdf = await extractText(ctx, '/x/os.pdf', '3-5');
    expect(pdf.total).toBe(42);
    expect(pdf.text).toContain('text for pages 3-5');
    const ppt = await extractText(ctx, '/x/deck.pptx', '1-2');
    expect(ppt.total).toBe(3);
    expect(ppt.text).toBe('--- slide 1 ---\nSlide 1 & more\n\n--- slide 2 ---\nSlide 2 & more');
  });
});

describe('explain this screen', () => {
  it("finds the working folder of the program inside a terminal", () => {
    const proc = mkdtempSync(join(tmpdir(), 'jarvis-proc-'));
    const mk = (pid: number, children: number[]) => {
      mkdirSync(join(proc, String(pid), 'task', String(pid)), { recursive: true });
      writeFileSync(join(proc, String(pid), 'task', String(pid), 'children'), children.join(' '));
    };
    mk(100, [200]);
    mk(200, [300]);
    mk(300, []);
    symlinkSync('/home/me/project', join(proc, '300', 'cwd'));
    expect(terminalCwd(100, proc)).toBe('/home/me/project');
    expect(terminalCwd(300, proc)).toBeNull();
    expect(terminalCwd(undefined, proc)).toBeNull();
  });
});
