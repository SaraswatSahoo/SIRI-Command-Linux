import { BaseAIProvider } from './base.js';
import { getConfig } from '../../config/env.js';
import { createLogger } from '../../utils/logger.js';

const logger = createLogger('ollama-provider');

/**
 * Ollama local LLM provider.
 * Connects to a locally running Ollama instance via REST API.
 * No API key needed — fully offline/private.
 */
export class OllamaProvider extends BaseAIProvider {
  readonly name = 'ollama';
  private baseUrl: string;
  private modelName: string;

  constructor() {
    super();
    const config = getConfig();
    this.baseUrl = config.OLLAMA_HOST;
    this.modelName = config.OLLAMA_MODEL;
    logger.info({ baseUrl: this.baseUrl, model: this.modelName }, 'Ollama provider initialized');
  }

  async generateIntent(systemPrompt: string, userPrompt: string): Promise<string> {
    return this.retry(async () => {
      const response = await fetch(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.modelName,
          system: systemPrompt,
          prompt: userPrompt,
          format: 'json',
          stream: false,
          options: {
            temperature: 0.1,
            num_predict: 2048,
          },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Ollama API error (${response.status}): ${errorText}`);
      }

      const data = (await response.json()) as { response: string };
      logger.debug({ responseLength: data.response.length, model: this.modelName }, 'Ollama response received');
      return this.cleanResponse(data.response);
    });
  }

  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(3000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
