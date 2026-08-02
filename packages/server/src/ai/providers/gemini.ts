import { GoogleGenerativeAI } from '@google/generative-ai';
import { BaseAIProvider } from './base.js';
import { getConfig } from '../../config/env.js';
import { createLogger } from '../../utils/logger.js';

const logger = createLogger('gemini-provider');

/**
 * Google Gemini AI provider.
 * Uses the @google/generative-ai SDK with JSON output mode for reliable structured responses.
 */
export class GeminiProvider extends BaseAIProvider {
  readonly name = 'gemini';
  private genAI: GoogleGenerativeAI;
  private modelName: string;

  constructor() {
    super();
    const config = getConfig();
    if (!config.GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY is required for Gemini provider');
    }
    this.genAI = new GoogleGenerativeAI(config.GEMINI_API_KEY);
    this.modelName = config.GEMINI_MODEL;
    logger.info({ model: this.modelName }, 'Gemini provider initialized');
  }

  async generateIntent(systemPrompt: string, userPrompt: string): Promise<string> {
    return this.retry(async () => {
      const model = this.genAI.getGenerativeModel({
        model: this.modelName,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
          maxOutputTokens: 2048,
        },
        systemInstruction: systemPrompt,
      });

      const result = await model.generateContent(userPrompt);
      const response = result.response;
      const text = response.text();

      logger.debug({ responseLength: text.length }, 'Gemini response received');
      return this.cleanResponse(text);
    });
  }

  async isAvailable(): Promise<boolean> {
    try {
      const config = getConfig();
      return !!config.GEMINI_API_KEY;
    } catch {
      return false;
    }
  }
}
