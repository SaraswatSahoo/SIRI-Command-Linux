import type { PluginMetadata, PluginCapability, ExecutionResult } from '@siri-command/shared';

export interface PluginContext {
  shell: any;
  platform: any;
  logger: any;
}

export interface IPlugin {
  metadata: PluginMetadata;
  capabilities: PluginCapability[];
  initialize(context: PluginContext): Promise<void>;
  execute(capabilityName: string, args: Record<string, any>): Promise<ExecutionResult>;
  shutdown(): Promise<void>;
  healthCheck(): Promise<any>;
}
