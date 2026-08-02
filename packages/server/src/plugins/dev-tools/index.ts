import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { GitManager } from './git.js';
import { DockerManager } from './docker.js';
import { KubernetesManager, TerminalManager, TmuxManager, ProjectScaffolder } from './misc.js';

export class DevToolsPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'dev-tools-plugin',
    name: 'Developer Tools',
    version: '1.0.0',
    description: 'Git, Docker, Tmux, and other dev tools integration',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'dev_git_clone', description: 'Clone a repository' },
    { name: 'dev_git_status', description: 'Show git status' },
    { name: 'dev_docker_ps', description: 'List containers' },
    { name: 'dev_docker_compose_up', description: 'Docker compose up' },
    { name: 'dev_create_project', description: 'Scaffold a new project' },
    { name: 'dev_open_terminal', description: 'Open terminal' }
  ];

  private git!: GitManager;
  private docker!: DockerManager;
  private k8s!: KubernetesManager;
  private terminal!: TerminalManager;
  private tmux!: TmuxManager;
  private scaffolder!: ProjectScaffolder;

  async initialize(context: PluginContext): Promise<void> {
    this.git = new GitManager(context.shell);
    this.docker = new DockerManager(context.shell);
    this.k8s = new KubernetesManager(context.shell);
    this.terminal = new TerminalManager(context.shell);
    this.tmux = new TmuxManager(context.shell);
    this.scaffolder = new ProjectScaffolder(context.shell);
  }

  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    try {
      switch (action) {
        case 'dev_git_clone': return { success: true, data: await this.git.clone(params.url as string, params.dir as string) };
        case 'dev_git_status': return { success: true, data: await this.git.status(params.cwd as string) };
        case 'dev_docker_ps': return { success: true, data: await this.docker.ps() };
        case 'dev_docker_compose_up': await this.docker.composeUp(params.cwd as string); break;
        case 'dev_create_project': await this.scaffolder.scaffold(params.type as string, params.name as string); break;
        case 'dev_open_terminal': await this.terminal.openTerminal(params.dir as string); break;
        default: return { success: false, error: 'Unknown action' };
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async healthCheck(): Promise<PluginHealthStatus> {
    return { status: 'healthy' };
  }

  async shutdown(): Promise<void> {}
}
