import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import type { Exec } from './exec.js';
import { createLogger } from '../logger.js';

const log = createLogger('browser');

export const BROWSER_PORT = 9333;
export const BROWSER_PROFILE = join(homedir(), '.local', 'share', 'jarvis', 'chrome');

/** Words on a button/link that mean the click sends, buys, deletes, posts or submits something. */
export const CONSEQUENTIAL =
  /\b(buy|pay|purchase|checkout|check out|place order|order now|send|post|publish|tweet|reply|submit|delete|remove|discard|transfer|withdraw|donate|subscribe|unsubscribe|confirm|book now|reserve|sign out|log ?out|apply|accept|merge|close account|deactivate)\b/i;

export interface PageElement {
  ref: number;
  role: string;
  name: string;
}

/**
 * JARVIS's own Chrome window: a separate profile with remote debugging on localhost, so your
 * everyday Chrome profile is never driven. Started on demand; reconnects if it was closed.
 */
export class JarvisBrowser {
  private browser: Browser | null = null;
  private current: Page | null = null;

  constructor(
    private readonly exec: Exec,
    private readonly binary = ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser'].find((b) => exec.has(b)) ?? null,
  ) {}

  get available(): boolean {
    return this.binary !== null;
  }

  private async connect(): Promise<Browser | null> {
    const { chromium } = await import('playwright-core');
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${BROWSER_PORT}`, { timeout: 3000 });
    } catch {
      return null;
    }
  }

  async context(): Promise<BrowserContext> {
    if (this.browser?.isConnected()) return this.browser.contexts()[0]!;
    this.browser = await this.connect();
    if (!this.browser) {
      if (!this.binary) throw new Error('Chrome or Chromium is not installed.');
      mkdirSync(BROWSER_PROFILE, { recursive: true });
      await this.exec.launch(this.binary, [
        `--user-data-dir=${BROWSER_PROFILE}`,
        `--remote-debugging-port=${BROWSER_PORT}`,
        '--remote-debugging-address=127.0.0.1',
        '--no-first-run',
        '--no-default-browser-check',
        '--class=jarvis-browser',
      ]);
      for (let i = 0; i < 40 && !this.browser; i++) {
        await new Promise((r) => setTimeout(r, 250));
        this.browser = await this.connect();
      }
      if (!this.browser) throw new Error("JARVIS's browser didn't start.");
      log.info('Started the JARVIS browser');
    }
    this.browser.on('disconnected', () => {
      this.browser = null;
      this.current = null;
    });
    return this.browser.contexts()[0]!;
  }

  /** The tab JARVIS is working in (the last one it used or opened, else the newest). */
  async page(): Promise<Page> {
    const ctx = await this.context();
    if (this.current && !this.current.isClosed()) return this.current;
    const pages = ctx.pages();
    this.current = pages[pages.length - 1] ?? (await ctx.newPage());
    return this.current;
  }

  async open(url: string, newTab: boolean): Promise<Page> {
    const ctx = await this.context();
    let page = newTab ? await ctx.newPage() : await this.page();
    if (!newTab && page.isClosed()) page = await ctx.newPage();
    this.current = page;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.bringToFront().catch(() => {});
    return page;
  }

  async tabs(): Promise<Page[]> {
    return (await this.context()).pages();
  }

  use(page: Page): void {
    this.current = page;
  }

  async close(): Promise<void> {
    await this.browser?.close().catch(() => {});
    this.browser = null;
  }
}

/** In-page script (plain JS: runs inside Chrome, not Node). */
const SNAPSHOT_JS = `(limit) => {
  const sel = 'a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=combobox], [role=searchbox], [role=textbox], [contenteditable=""], [contenteditable=true]';
  const out = [];
  let n = 0;
  document.querySelectorAll('[data-jarvis-ref]').forEach((e) => e.removeAttribute('data-jarvis-ref'));
  for (const el of Array.from(document.querySelectorAll(sel))) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || st.visibility === 'hidden' || st.display === 'none') continue;
    const tag = el.tagName.toLowerCase();
    const isButtonInput = tag === 'input' && ['submit', 'button'].includes(el.type);
    const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'input' ? 'input:' + (el.type || 'text') : tag);
    const name = (el.getAttribute('aria-label') || (el.innerText || '').trim() || el.placeholder || el.getAttribute('title') || (isButtonInput ? el.value : '') || el.getAttribute('name') || '')
      .replace(/\\s+/g, ' ').slice(0, 80);
    if (!name && tag !== 'input' && tag !== 'textarea' && tag !== 'select') continue;
    el.setAttribute('data-jarvis-ref', String(++n));
    const value = tag === 'input' && el.value && !isButtonInput ? ' [value: ' + el.value.slice(0, 40) + ']' : '';
    out.push({ ref: n, role, name: name + value });
    if (n >= 150) break;
  }
  const text = ((document.body && document.body.innerText) || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, limit);
  return { title: document.title, url: location.href, text, elements: out };
}`;

const NAME_JS = `(el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim().slice(0, 120)`;

/** Marks visible interactive elements with data-jarvis-ref and returns them with the page text. */
export async function snapshot(page: Page, maxText = 6000): Promise<{ title: string; url: string; text: string; elements: PageElement[] }> {
  return (await page.evaluate(`(${SNAPSHOT_JS})(${Number(maxText)})`)) as { title: string; url: string; text: string; elements: PageElement[] };
}

/** The accessible name of a marked element, as the page has it now. */
export async function elementName(page: Page, ref: number): Promise<string | null> {
  const loc = page.locator(`[data-jarvis-ref="${ref}"]`);
  if ((await loc.count()) === 0) return null;
  return (await loc.first().evaluate(new Function('el', `return (${NAME_JS})(el)`) as (el: unknown) => string)) as string;
}
