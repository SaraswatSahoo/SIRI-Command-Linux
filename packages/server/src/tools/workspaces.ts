import { z } from 'zod';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { findProjects, matchProject, type Project } from './coding.js';
import { Hyprland } from '../desktop/hyprland.js';

const group = 'Workspaces';

const COMPOSE_FILES = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];

export interface WorkspaceSetup {
  project: string;
  workspace?: number;
  urls: string[];
  commands: string[];
  editor: boolean;
  compose: boolean;
}

const setupName = (project: string) => `set up ${project}`;

async function resolveProject(ctx: ToolContext, query: string): Promise<Project> {
  const hit = matchProject(query, await findProjects(ctx))[0];
  if (!hit) throw new ToolError(`I couldn't find a project called "${query}". Say "list my projects" to see them.`);
  return hit;
}

/** The saved setup for a project (stored as a routine), if any. */
export function savedSetup(ctx: Pick<ToolContext, 'routines'>, project: string): Partial<WorkspaceSetup> | null {
  const r = ctx.routines.findByName(setupName(project));
  const step = r?.steps.find((s) => s.tool === 'setup_workspace');
  return step ? (step.input as Partial<WorkspaceSetup>) : null;
}

/** First workspace (1–10) with no windows on it. */
async function emptyWorkspace(hypr: Hyprland): Promise<number> {
  const used = new Set((await hypr.clients()).map((c) => c.workspace.id));
  for (let i = 1; i <= 10; i++) if (!used.has(i)) return i;
  return 10;
}

export const workspaceTools = [
  defineTool({
    name: 'setup_workspace',
    group,
    description:
      'Set up a whole project to work on, in one go, on its own workspace: opens the editor at the repo, a terminal there ' +
      '(running `docker compose up -d` if the project has a compose file), the project\'s saved browser tabs and commands. ' +
      'Uses the setup saved with save_workspace_setup if there is one. E.g. "set up caliiber", "let\'s work on the website".',
    input: z.object({
      project: z.string().min(1).max(100),
      workspace: z.number().int().min(1).max(10).optional().describe('Default: the saved one, else the first empty workspace'),
      urls: z.array(z.string().url().max(2000)).max(10).optional(),
      commands: z.array(z.string().min(1).max(500)).max(5).optional().describe('Extra commands to run in visible terminals'),
      editor: z.boolean().optional(),
      compose: z.boolean().optional().describe('Start docker compose if the project has a compose file (default true)'),
    }),
    risk: 'safe',
    async run(input, ctx) {
      const project = await resolveProject(ctx, input.project);
      const saved = savedSetup(ctx, project.name) ?? {};
      const setup: WorkspaceSetup = {
        project: project.name,
        workspace: input.workspace ?? saved.workspace,
        urls: input.urls ?? saved.urls ?? [],
        commands: input.commands ?? saved.commands ?? [],
        editor: input.editor ?? saved.editor ?? true,
        compose: input.compose ?? saved.compose ?? true,
      };
      const hypr = new Hyprland(ctx.exec);
      const ws = setup.workspace ?? (hypr.available() ? await emptyWorkspace(hypr) : undefined);
      if (ws && hypr.available()) await hypr.act({ kind: 'workspace', id: ws });
      const done: string[] = [];
      const failed: string[] = [];
      const step = async (label: string, tool: string, toolInput: Record<string, unknown>) => {
        const r = await ctx.runTool(tool, toolInput);
        (r.ok ? done : failed).push(r.ok ? label : `${label} (${r.summary})`);
        await new Promise((res) => setTimeout(res, 400)); // let each window appear in order
      };
      if (setup.editor) await step('the editor', 'open_in_editor', { path: project.path });
      const compose = setup.compose && COMPOSE_FILES.some((f) => existsSync(join(project.path, f)));
      if (compose) await step('docker compose', 'run_command', { command: 'docker compose up -d', folder: project.path });
      else await step('a terminal', 'open_terminal', { folder: project.path });
      for (const command of setup.commands) await step(command, 'run_command', { command, folder: project.path });
      for (const url of setup.urls) await step(new URL(url).hostname, 'open_url', { url });
      const where = ws ? ` on workspace ${ws}` : '';
      const path = project.path.replace(homedir(), '~');
      return `Set up ${project.name} (${path})${where}: ${done.join(', ') || 'nothing'}${failed.length ? `. Couldn't open: ${failed.join(', ')}` : ''}.`;
    },
  }),

  defineTool({
    name: 'save_workspace_setup',
    group,
    description:
      'Remember how the user likes a project set up (workspace number, browser tabs, extra commands like "npm run dev"), so ' +
      '"set up <project>" recreates it. Saved as a routine they can see on the dashboard.',
    input: z.object({
      project: z.string().min(1).max(100),
      workspace: z.number().int().min(1).max(10).optional(),
      urls: z.array(z.string().url().max(2000)).max(10).default([]),
      commands: z.array(z.string().min(1).max(500)).max(5).default([]),
      editor: z.boolean().default(true),
      compose: z.boolean().default(true),
    }),
    risk: 'safe',
    async run(input, ctx) {
      const project = await resolveProject(ctx, input.project);
      const existing = ctx.routines.findByName(setupName(project.name));
      if (existing) ctx.routines.remove(existing.id);
      ctx.routines.save({
        name: setupName(project.name),
        description: `Opens ${project.name}${input.workspace ? ` on workspace ${input.workspace}` : ''}: editor, terminal${input.urls.length ? `, ${input.urls.length} tabs` : ''}${input.commands.length ? `, ${input.commands.join(', ')}` : ''}.`,
        triggers: [setupName(project.name), `work on ${project.name}`, `open ${project.name}`],
        steps: [{ tool: 'setup_workspace', input: { ...input, project: project.name } }],
      });
      return `Saved. Say "set up ${project.name}" any time to open it like that.`;
    },
  }),

  defineTool({
    name: 'close_workspace',
    group,
    description: 'Close every window on a workspace (e.g. when done with a project). Apps may lose unsaved work, so this asks first.',
    input: z.object({ workspace: z.number().int().min(1).max(10) }),
    risk: 'confirm',
    describe: ({ workspace }) => `close every window on workspace ${workspace}`,
    async run({ workspace }, ctx) {
      const hypr = new Hyprland(ctx.exec);
      const windows = (await hypr.clients()).filter((c) => c.workspace.id === workspace);
      if (!windows.length) return `Workspace ${workspace} is already empty.`;
      for (const w of windows) await hypr.act({ kind: 'close_window', address: w.address });
      return `Closed ${windows.length} window${windows.length === 1 ? '' : 's'} on workspace ${workspace}: ${[...new Set(windows.map((w) => w.class))].join(', ')}.`;
    },
  }),
];
