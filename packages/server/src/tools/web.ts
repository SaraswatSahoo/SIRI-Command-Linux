import { z } from 'zod';
import { defineTool, ToolError, type ToolContext } from './types.js';

const group = 'Browser & web';

/** Accepts "github.com", "https://x.y/z"; rejects javascript:, file:, etc. */
export function normalizeUrl(raw: string): string {
  let s = raw.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new ToolError(`"${raw}" is not a valid web address.`);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ToolError('Only http and https links can be opened.');
  if (!u.hostname.includes('.') && u.hostname !== 'localhost') throw new ToolError(`"${raw}" is not a valid web address.`);
  return u.toString();
}

async function openInBrowser(ctx: ToolContext, url: string): Promise<void> {
  await ctx.exec.launch('xdg-open', [url]);
}

const SEARCH_SITES: Record<string, (q: string) => string> = {
  google: (q) => `https://www.google.com/search?q=${q}`,
  youtube: (q) => `https://www.youtube.com/results?search_query=${q}`,
  github: (q) => `https://github.com/search?q=${q}&type=repositories`,
  wikipedia: (q) => `https://en.wikipedia.org/w/index.php?search=${q}`,
  maps: (q) => `https://www.google.com/maps/search/${q}`,
  images: (q) => `https://www.google.com/search?tbm=isch&q=${q}`,
  amazon: (q) => `https://www.amazon.com/s?k=${q}`,
  reddit: (q) => `https://www.reddit.com/search/?q=${q}`,
  duckduckgo: (q) => `https://duckduckgo.com/?q=${q}`,
  stackoverflow: (q) => `https://stackoverflow.com/search?q=${q}`,
  archwiki: (q) => `https://wiki.archlinux.org/index.php?search=${q}`,
  aur: (q) => `https://aur.archlinux.org/packages?K=${q}`,
};

/** Finds the first video for a search without needing an API key. Returns null if YouTube changes its page. */
export async function findYouTubeVideo(query: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const m = html.match(/"videoRenderer":\{"videoId":"([\w-]{11})"/) ?? html.match(/"videoId":"([\w-]{11})"/);
    return m ? m[1]! : null;
  } catch {
    return null;
  }
}

export const webTools = [
  defineTool({
    name: 'open_url',
    group,
    description: 'Open a website in the default browser (new tab). Accepts full URLs or domains like "github.com".',
    input: z.object({ url: z.string().min(3).max(2000) }),
    risk: 'safe',
    async run({ url }, ctx) {
      const u = normalizeUrl(url);
      await openInBrowser(ctx, u);
      return `Opened ${u}.`;
    },
  }),

  defineTool({
    name: 'search_in_browser',
    group,
    description:
      'Open a search results page in the browser for the user to look at. Sites: ' +
      `${Object.keys(SEARCH_SITES).join(', ')}. (To answer a question yourself, use web_search instead.)`,
    input: z.object({
      query: z.string().min(1).max(500),
      site: z.enum(Object.keys(SEARCH_SITES) as [string, ...string[]]).default('google'),
    }),
    risk: 'safe',
    async run({ query, site }, ctx) {
      const url = SEARCH_SITES[site]!(encodeURIComponent(query));
      await openInBrowser(ctx, url);
      return `Opened ${site} results for "${query}".`;
    },
  }),

  defineTool({
    name: 'play_on_youtube',
    group,
    description: 'Find a song or video on YouTube and start playing the top result in the browser.',
    input: z.object({ query: z.string().min(1).max(300).describe('Song, artist, or video to play') }),
    risk: 'safe',
    async run({ query }, ctx) {
      const id = await findYouTubeVideo(query);
      if (id) {
        await openInBrowser(ctx, `https://www.youtube.com/watch?v=${id}`);
        return `Playing the top YouTube result for "${query}".`;
      }
      await openInBrowser(ctx, SEARCH_SITES.youtube!(encodeURIComponent(query)));
      return `Couldn't pick a video automatically, so I opened YouTube results for "${query}".`;
    },
  }),
];
