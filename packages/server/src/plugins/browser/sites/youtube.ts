import { TabManager } from '../tab-manager.js';
import * as playwright from 'playwright';

export class YouTubeHandler {
  constructor(private tabManager: TabManager) {}

  async getYouTubePage(): Promise<playwright.Page> {
    return this.tabManager.getOrCreateTab('https://www.youtube.com', /youtube\.com/);
  }

  async play(): Promise<void> {
    const page = await this.getYouTubePage();
    await page.keyboard.press('k');
  }

  async pause(): Promise<void> {
    const page = await this.getYouTubePage();
    await page.keyboard.press('k');
  }

  async next(): Promise<void> {
    const page = await this.getYouTubePage();
    await page.keyboard.down('Shift');
    await page.keyboard.press('N');
    await page.keyboard.up('Shift');
  }

  async previous(): Promise<void> {
    const page = await this.getYouTubePage();
    await page.keyboard.down('Shift');
    await page.keyboard.press('P');
    await page.keyboard.up('Shift');
  }

  async search(query: string): Promise<void> {
    return this.searchAndPlay(query);
  }

  async searchAndPlay(query: string): Promise<void> {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const page = await this.tabManager.getOrCreateTab(searchUrl, /youtube\.com/);
    try {
      await page.waitForSelector('ytd-video-renderer a#video-title', { timeout: 3000 });
      await page.click('ytd-video-renderer a#video-title');
    } catch {
      // If clicking first video fails, the search results page remains active
    }
  }

  async toggleFullscreen(): Promise<void> {
    const page = await this.getYouTubePage();
    await page.keyboard.press('f');
  }

  async skipAd(): Promise<void> {
    const page = await this.getYouTubePage();
    try {
      await page.click('.ytp-ad-skip-button', { timeout: 1000 });
    } catch {
      // no ad to skip
    }
  }
}
