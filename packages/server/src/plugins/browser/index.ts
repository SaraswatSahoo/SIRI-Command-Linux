import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { BrowserManager } from './browser-manager.js';
import { TabManager } from './tab-manager.js';
import { BrowserActions } from './actions.js';

export class BrowserPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'browser-plugin',
    name: 'Browser Automation',
    version: '1.0.0',
    description: 'Control Chrome/Brave via Playwright CDP with Tab Reuse',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'browser_navigate', description: 'Open a website' },
    { name: 'browser_search', description: 'Search Google for a query' },
    { name: 'browser_tab_close', description: 'Close current tab' },
    { name: 'browser_tab_switch', description: 'Switch to a tab by title/URL' },
    { name: 'browser_youtube_play', description: 'Play/pause YouTube' },
    { name: 'browser_youtube_search', description: 'Search and play YouTube video' }
  ];

  private manager!: BrowserManager;
  private tabManager!: TabManager;
  private actions!: BrowserActions;

  async initialize(context: PluginContext): Promise<void> {
    this.manager = new BrowserManager(context.shell);
    this.tabManager = new TabManager(this.manager);
    this.actions = new BrowserActions(this.manager, this.tabManager);
  }

  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    const targetUrl: string = typeof params.url === 'string' ? params.url : typeof params.query === 'string' ? params.query : 'https://google.com';
    const searchQuery: string = typeof params.query === 'string' ? params.query : targetUrl;

    try {
      await this.manager.connect();

      switch (action) {
        case 'browser_navigate':
          if (targetUrl.includes('youtube.com/results?search_query=')) {
            const queryMatch = targetUrl.match(/search_query=([^&]+)/);
            const extractedQuery: string = (queryMatch && queryMatch[1]) ? decodeURIComponent(queryMatch[1]) : 'lofi music';
            await this.actions.youtube.searchAndPlay(extractedQuery);
          } else {
            await this.tabManager.getOrCreateTab(targetUrl);
          }
          break;
        case 'browser_search':
          await this.actions.google.search(searchQuery);
          break;
        case 'browser_youtube_play':
          await this.actions.youtube.play();
          break;
        case 'browser_youtube_search':
          await this.actions.youtube.searchAndPlay(searchQuery);
          break;
        default:
          await this.tabManager.getOrCreateTab(targetUrl);
          break;
      }
      return { success: true, voiceResponse: `Opening ${targetUrl}` };
    } catch (e) {
      // Fallback: OS browser launch if CDP is disconnected
      try {
        await this.manager.openUrlFallback(targetUrl);
        return { success: true, voiceResponse: `Opened ${targetUrl} in active browser profile` };
      } catch (fallbackErr) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }
  }

  async healthCheck(): Promise<PluginHealthStatus> {
    return { status: 'healthy' };
  }

  async shutdown(): Promise<void> {
    await this.manager.disconnect();
  }
}
