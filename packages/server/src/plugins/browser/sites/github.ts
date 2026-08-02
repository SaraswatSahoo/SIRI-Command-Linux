import { TabManager } from '../tab-manager.js';

export class GitHubHandler {
  constructor(private tabManager: TabManager) {}

  async navigateToRepo(owner: string, repo: string): Promise<void> {
    await this.tabManager.getOrCreateTab(`https://github.com/${owner}/${repo}`);
  }

  async navigateToUser(username: string): Promise<void> {
    await this.tabManager.getOrCreateTab(`https://github.com/${username}`);
  }
}
