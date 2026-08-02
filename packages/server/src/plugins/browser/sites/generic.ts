import { TabManager } from '../tab-manager.js';
import * as playwright from 'playwright';

export class GenericHandler {
  constructor(private tabManager: TabManager) {}

  async navigate(url: string): Promise<playwright.Page> {
    return this.tabManager.getOrCreateTab(url);
  }

  async getCurrentPage(): Promise<playwright.Page | null> {
    const context = await this.tabManager.getContext();
    const pages = context.pages();
    // Getting the currently active page is tricky via CDP without tracking,
    // usually we just take the last active or first page.
    return pages.length > 0 ? (pages[pages.length - 1] as playwright.Page) : null;
  }

  async scroll(direction: 'up' | 'down'): Promise<void> {
    const page = await this.getCurrentPage();
    if (!page) return;
    const amount = direction === 'down' ? 500 : -500;
    await page.mouse.wheel(0, amount);
  }
}
