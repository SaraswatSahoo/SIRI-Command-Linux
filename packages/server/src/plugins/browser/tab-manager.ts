import * as playwright from 'playwright';
import { BrowserManager } from './browser-manager.js';

export class TabManager {
  constructor(private manager: BrowserManager) {}

  async getContext(): Promise<playwright.BrowserContext> {
    const browser = await this.manager.connect();
    const contexts = browser.contexts();
    if (contexts.length > 0) return contexts[0] as playwright.BrowserContext;
    return browser.contexts()[0] as playwright.BrowserContext;
  }

  async findTabByUrl(urlPattern: string | RegExp): Promise<playwright.Page | null> {
    try {
      const context = await this.getContext();
      for (const page of context.pages()) {
        if (typeof urlPattern === 'string') {
          if (page.url().includes(urlPattern)) return page;
        } else {
          if (urlPattern.test(page.url())) return page;
        }
      }
    } catch {
      // Browser context error
    }
    return null;
  }

  async findTabByTitle(titlePattern: string | RegExp): Promise<playwright.Page | null> {
    try {
      const context = await this.getContext();
      for (const page of context.pages()) {
        const title = await page.title();
        if (typeof titlePattern === 'string') {
          if (title.includes(titlePattern)) return page;
        } else {
          if (titlePattern.test(title)) return page;
        }
      }
    } catch {
      // Browser context error
    }
    return null;
  }

  async getOrCreateTab(url: string, matchPattern?: string | RegExp): Promise<playwright.Page> {
    // 1. Try matching pattern (e.g. /youtube\.com/)
    if (matchPattern) {
      const existing = await this.findTabByUrl(matchPattern);
      if (existing) {
        await existing.bringToFront();
        if (existing.url() !== url) {
          await existing.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
        }
        return existing;
      }
    }

    // 2. Try matching target domain
    try {
      const domain = new URL(url).hostname.replace('www.', '');
      const existingDomainTab = await this.findTabByUrl(domain);
      if (existingDomainTab) {
        await existingDomainTab.bringToFront();
        await existingDomainTab.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
        return existingDomainTab;
      }
    } catch {
      // Ignore URL parse error
    }

    // 3. Try reusing empty tab
    const context = await this.getContext();
    const pages = context.pages();
    const blankPage = pages.find((p) => p.url() === 'about:blank' || p.url() === '');
    if (blankPage) {
      await blankPage.bringToFront();
      await blankPage.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
      return blankPage;
    }

    // 4. Create new tab in existing browser context/profile
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
    return page;
  }

  async closeTab(page: playwright.Page): Promise<void> {
    await page.close();
  }

  async focusTab(page: playwright.Page): Promise<void> {
    await page.bringToFront();
  }

  async listTabs(): Promise<{ title: string; url: string }[]> {
    const context = await this.getContext();
    const tabs: { title: string; url: string }[] = [];
    for (const page of context.pages()) {
      tabs.push({ title: await page.title(), url: page.url() });
    }
    return tabs;
  }
}
