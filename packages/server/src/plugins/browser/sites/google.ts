import { TabManager } from '../tab-manager.js';

export class GoogleHandler {
  constructor(private tabManager: TabManager) {}

  async search(query: string): Promise<void> {
    const page = await this.tabManager.getOrCreateTab('https://www.google.com', /google\.com/);
    await page.fill('textarea[name="q"], input[name="q"]', query);
    await page.keyboard.press('Enter');
  }
}
