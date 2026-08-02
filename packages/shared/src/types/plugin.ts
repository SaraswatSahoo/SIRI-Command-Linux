// ============================================
// Plugin Types
// ============================================

export type SupportedOS = 'windows' | 'linux' | 'darwin';

export interface PluginCapability {
  name: string;
  description: string;
  keywords?: string[];
  parameters?: PluginParameter[];
  examples?: string[];
}

export interface PluginParameter {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description: string;
  required: boolean;
  default?: unknown;
  enum?: string[];
}

export interface PluginMetadata {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  supportedOS?: SupportedOS[];
  category?: PluginCategory;
  icon?: string;
}

export type PluginCategory =
  | 'browser'
  | 'system'
  | 'media'
  | 'dev-tools'
  | 'package-manager'
  | 'workflow'
  | 'file-manager'
  | 'network'
  | 'custom';

export interface PluginHealthStatus {
  pluginId?: string;
  healthy?: boolean;
  status?: string;
  message?: string;
  lastChecked?: string;
  details?: Record<string, unknown>;
}

export interface PluginInfo extends PluginMetadata {
  enabled: boolean;
  capabilities: PluginCapability[];
  health: PluginHealthStatus;
}

export interface ExecutionResult {
  success: boolean;
  data?: unknown;
  error?: string;
  logs?: string[];
  voiceResponse?: string;
}
