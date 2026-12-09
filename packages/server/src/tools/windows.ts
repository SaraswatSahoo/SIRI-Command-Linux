import { z } from 'zod';
import { defineTool, ToolError } from './types.js';
import { Hyprland, describeWindow } from '../desktop/hyprland.js';

const group = 'Apps & windows';

export const windowTools = [
  defineTool({
    name: 'launch_app',
    group,
    description:
      'Open an installed desktop application by its everyday name ("firefox", "vs code", "files", "terminal", "spotify", "browser"). ' +
      'Uses the system app menu entries, so only real installed apps can be opened. To open a website use open_url instead.',
    input: z.object({ name: z.string().min(1).max(100).describe('App name as the user said it') }),
    risk: 'safe',
    async run({ name }, ctx) {
      const { app, suggestions } = await ctx.apps.resolve(name);
      if (!app) {
        throw new ToolError(
          suggestions.length
            ? `No app called "${name}". Closest matches: ${suggestions.join(', ')}.`
            : `No installed app matches "${name}". It may need installing (try search_packages).`,
        );
      }
      await ctx.apps.launch(app);
      return `Launched ${app.name}.`;
    },
  }),

  defineTool({
    name: 'list_apps',
    group,
    description: 'Search the installed applications (useful when unsure of an app\'s exact name).',
    input: z.object({ query: z.string().max(100).default('').describe('Optional filter, e.g. "editor" or "music"') }),
    risk: 'safe',
    async run({ query }, ctx) {
      const all = ctx.apps.list().filter((a) => !a.noDisplay);
      const q = query.toLowerCase();
      const hits = q
        ? all.filter((a) => [a.name, a.genericName, ...a.keywords, ...a.categories].some((s) => s.toLowerCase().includes(q)))
        : all;
      if (!hits.length) return `No installed apps match "${query}".`;
      return hits
        .slice(0, 40)
        .map((a) => `${a.name}${a.genericName ? ` (${a.genericName})` : ''}`)
        .sort()
        .join('\n');
    },
  }),

  defineTool({
    name: 'list_windows',
    group,
    description: 'List open windows with their app, title and workspace. Also shows which window is focused.',
    input: z.object({}),
    risk: 'safe',
    async run(_input, ctx) {
      const hypr = new Hyprland(ctx.exec);
      const [clients, active] = await Promise.all([hypr.clients(), hypr.activeWindow()]);
      if (!clients.length) return 'No windows are open.';
      return clients
        .sort((a, b) => a.workspace.id - b.workspace.id)
        .map((c) => `${c.address === active?.address ? '* ' : '- '}${describeWindow(c)}`)
        .join('\n');
    },
  }),

  defineTool({
    name: 'focus_window',
    group,
    description: 'Bring an open window to the front by app name or title words (e.g. "chrome", "the terminal", "spotify").',
    input: z.object({ query: z.string().min(1).max(100) }),
    risk: 'safe',
    async run({ query }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      const [match] = await hypr.findWindows(query);
      if (!match) throw new ToolError(`No open window matches "${query}".`);
      await hypr.act({ kind: 'focus_window', address: match.address });
      return `Focused ${describeWindow(match)}.`;
    },
  }),

  defineTool({
    name: 'close_window',
    group,
    description:
      'Close windows gracefully (like clicking X, so apps can ask to save). Use target "active" for the focused window, ' +
      'or an app name/title. Set all=true to close every matching window.',
    input: z.object({
      target: z.string().min(1).max(100).describe('"active" or an app name / title words'),
      all: z.boolean().default(false),
    }),
    risk: (i) => (i.all ? 'confirm' : 'safe'),
    describe: (i) => (i.all ? `close every window matching "${i.target}"` : `close the ${i.target} window`),
    async run({ target, all }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      if (target.toLowerCase() === 'active') {
        const w = await hypr.activeWindow();
        if (!w) throw new ToolError('There is no focused window.');
        await hypr.act({ kind: 'close_window', address: w.address });
        return `Closed ${describeWindow(w)}.`;
      }
      const matches = await hypr.findWindows(target);
      if (!matches.length) throw new ToolError(`No open window matches "${target}".`);
      const toClose = all ? matches : matches.slice(0, 1);
      for (const w of toClose) await hypr.act({ kind: 'close_window', address: w.address });
      return `Closed ${toClose.length} window${toClose.length > 1 ? 's' : ''}: ${toClose.map(describeWindow).join('; ')}.`;
    },
  }),

  defineTool({
    name: 'switch_workspace',
    group,
    description: 'Switch to a workspace number (1-10).',
    input: z.object({ workspace: z.number().int().min(1).max(10) }),
    risk: 'safe',
    async run({ workspace }, ctx) {
      await new Hyprland(ctx.exec).act({ kind: 'workspace', id: workspace });
      return `Switched to workspace ${workspace}.`;
    },
  }),

  defineTool({
    name: 'move_window_to_workspace',
    group,
    description: 'Move the focused window (or one matching a query) to another workspace.',
    input: z.object({
      workspace: z.number().int().min(1).max(10),
      window: z.string().max(100).optional().describe('App/title to move; omit for the focused window'),
      follow: z.boolean().default(false).describe('Also switch to that workspace'),
    }),
    risk: 'safe',
    async run({ workspace, window, follow }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      const w = window ? (await hypr.findWindows(window))[0] : await hypr.activeWindow();
      if (!w) throw new ToolError(window ? `No open window matches "${window}".` : 'There is no focused window.');
      await hypr.act({ kind: 'move_to_workspace', address: w.address, workspace, follow });
      return `Moved ${describeWindow(w)} to workspace ${workspace}.`;
    },
  }),

  defineTool({
    name: 'window_layout',
    group,
    description: 'Change the focused window: toggle fullscreen, maximize, floating, or pin it on all workspaces.',
    input: z.object({ action: z.enum(['fullscreen', 'maximize', 'float', 'pin']) }),
    risk: 'safe',
    async run({ action }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      if (!(await hypr.activeWindow())) throw new ToolError('There is no focused window.');
      if (action === 'fullscreen') await hypr.act({ kind: 'fullscreen', mode: 'fullscreen' });
      else if (action === 'maximize') await hypr.act({ kind: 'fullscreen', mode: 'maximized' });
      else if (action === 'float') await hypr.act({ kind: 'toggle_float' });
      else await hypr.act({ kind: 'pin' });
      return `Toggled ${action} on the focused window.`;
    },
  }),
];
