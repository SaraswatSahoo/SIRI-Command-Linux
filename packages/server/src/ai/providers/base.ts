import type { IAIProvider } from '../../core/interfaces/ai-provider.js';
import { createLogger } from '../../utils/logger.js';

const logger = createLogger('ai-base');

/**
 * Abstract base class for AI providers.
 * Provides common functionality like response cleaning and error handling.
 */
export abstract class BaseAIProvider implements IAIProvider {
  abstract readonly name: string;

  abstract generateIntent(systemPrompt: string, userPrompt: string): Promise<string>;

  abstract isAvailable(): Promise<boolean>;

  /**
   * Clean raw LLM response — remove markdown code blocks, extra whitespace.
   */
  protected cleanResponse(raw: string): string {
    let cleaned = raw.trim();

    // Remove markdown code blocks
    const codeBlockMatch = cleaned.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
    if (codeBlockMatch?.[1]) {
      cleaned = codeBlockMatch[1].trim();
    }

    return cleaned;
  }

  /**
   * Retry a function with exponential backoff.
   * Fails fast on 404, 401, 403 errors to allow immediate fallback execution.
   */
  protected async retry<T>(
    fn: () => Promise<T>,
    maxRetries: number = 2,
    baseDelayMs: number = 1000,
  ): Promise<T> {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // Fail fast on non-retryable status errors (404 Not Found, 401 Unauthorized, 403 Forbidden)
        const status = (error as any)?.status;
        const msg = String((error as any)?.message || '');
        if (status === 404 || status === 401 || status === 403 || msg.includes('404') || msg.includes('API_KEY')) {
          throw lastError;
        }

        if (attempt < maxRetries) {
          const delay = baseDelayMs * Math.pow(2, attempt);
          logger.warn({ attempt: attempt + 1, maxRetries, delay }, 'Retrying AI request');
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError;
  }
}
