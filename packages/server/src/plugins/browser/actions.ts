import { TabManager } from './tab-manager.js';
import { BrowserManager } from './browser-manager.js';
import { YouTubeHandler } from './sites/youtube.js';
import { GoogleHandler } from './sites/google.js';
import { GitHubHandler } from './sites/github.js';
import { GenericHandler } from './sites/generic.js';

export class BrowserActions {
  public youtube: YouTubeHandler;
  public google: GoogleHandler;
  public github: GitHubHandler;
  public generic: GenericHandler;

  constructor(
    public browserManager: BrowserManager,
    public tabManager: TabManager
  ) {
    this.youtube = new YouTubeHandler(tabManager);
    this.google = new GoogleHandler(tabManager);
    this.github = new GitHubHandler(tabManager);
    this.generic = new GenericHandler(tabManager);
  }
}
