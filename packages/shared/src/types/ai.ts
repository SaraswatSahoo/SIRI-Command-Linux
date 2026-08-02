// ============================================
// AI Types
// ============================================

export type AIProvider = 'gemini' | 'openai' | 'ollama';

export interface AIIntentResponse {
  intent: string;
  category: string;
  confidence: number;
  targetOS: 'windows' | 'linux' | 'auto';
  parameters: Record<string, unknown>;
  steps: AIExecutionStep[];
  voiceResponse: string;
  isMultiStep: boolean;
  requiresConfirmation: boolean;
}

export interface AIExecutionStep {
  plugin: string;
  action: string;
  params: Record<string, unknown>;
  description: string;
  order: number;
}

export interface AIProviderConfig {
  provider: AIProvider;
  apiKey?: string;
  model: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
}
