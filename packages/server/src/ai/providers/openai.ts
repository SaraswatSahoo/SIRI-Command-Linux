import OpenAI from 'openai';
import { BaseAIProvider } from './base.js';
import { getConfig } from '../../config/env.js';
import { createLogger } from '../../utils/logger.js';

const logger = createLogger('openai-provider');

/**
 * OpenAI AI provider.
 * Uses the openai SDK with JSON mode for structured intent responses.
 */
export class OpenAIProvider extends BaseAIProvider {
  readonly name = 'openai';
  private client: OpenAI;
  private modelName: string;

  constructor() {
    super();
    const config = getConfig();
    if (!config.OPENAI_API_KEY) {
      throw new Error('OPENAI_API_KEY is required for OpenAI provider');
    }
    this.client = new OpenAI({ apiKey: config.OPENAI_API_KEY });
    this.modelName = config.OPENAI_MODEL;
    logger.info({ model: this.modelName }, 'OpenAI provider initialized');
  }

  async generateIntent(systemPrompt: string, userPrompt: string): Promise<string> {
    return this.retry(async () => {
      const response = await this.client.chat.completions.create({
        model: this.modelName,
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 2048,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });

      const text = response.choices[0]?.message?.content ?? '{}';
      logger.debug({ responseLength: text.length, model: this.modelName }, 'OpenAI response received');
      return this.cleanResponse(text);
    });
  }

  async isAvailable(): Promise<boolean> {
    try {
      const config = getConfig();
      return !!config.OPENAI_API_KEY;
    } catch {
      return false;
    }
  }
}
