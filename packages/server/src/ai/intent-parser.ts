import type { AIIntentResponse, AIExecutionStep } from '@siri-command/shared';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('intent-parser');

/**
 * Parses and validates raw AI/LLM responses into structured AIIntentResponse objects.
 * Handles JSON extraction from mixed text, validation, and fallback generation.
 */
export class IntentParser {
  /**
   * Parse raw AI response text into a validated AIIntentResponse.
   */
  parse(rawResponse: string): AIIntentResponse {
    try {
      const json = this.extractJSON(rawResponse);
      const parsed = JSON.parse(json) as Record<string, unknown>;
      return this.validate(parsed);
    } catch (error) {
      logger.warn({ error, rawResponse: rawResponse.substring(0, 500) }, 'Failed to parse AI response');
      return this.createFallback(rawResponse);
    }
  }

  /**
   * Extract JSON from a response that may contain markdown code blocks or surrounding text.
   */
  private extractJSON(text: string): string {
    // Try direct JSON parse first
    const trimmed = text.trim();
    if (trimmed.startsWith('{')) return trimmed;

    // Try extracting from markdown code block
    const codeBlockMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
    if (codeBlockMatch?.[1]) return codeBlockMatch[1].trim();

    // Try finding JSON object in text
    const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
    if (jsonMatch?.[0]) return jsonMatch[0];

    throw new Error('No JSON found in response');
  }

  /**
   * Validate and normalize parsed JSON into AIIntentResponse.
   */
  private validate(parsed: Record<string, unknown>): AIIntentResponse {
    const steps: AIExecutionStep[] = Array.isArray(parsed['steps'])
      ? (parsed['steps'] as Array<Record<string, unknown>>).map((step, index) => ({
          plugin: String(step['plugin'] ?? ''),
          action: String(step['action'] ?? ''),
          params: (step['params'] as Record<string, unknown>) ?? {},
          description: String(step['description'] ?? ''),
          order: typeof step['order'] === 'number' ? step['order'] : index,
        }))
      : [];

    // If no steps but we have an intent, create a single step
    if (steps.length === 0 && parsed['intent']) {
      steps.push({
        plugin: String(parsed['category'] ?? 'system'),
        action: String(parsed['intent']),
        params: (parsed['parameters'] as Record<string, unknown>) ?? {},
        description: String(parsed['voiceResponse'] ?? ''),
        order: 0,
      });
    }

    return {
      intent: String(parsed['intent'] ?? 'unknown'),
      category: String(parsed['category'] ?? 'system'),
      confidence: typeof parsed['confidence'] === 'number' ? parsed['confidence'] : 0.5,
      targetOS: this.parseTargetOS(parsed['targetOS']),
      parameters: (parsed['parameters'] as Record<string, unknown>) ?? {},
      steps,
      voiceResponse: String(parsed['voiceResponse'] ?? 'Command received'),
      isMultiStep: steps.length > 1,
      requiresConfirmation: parsed['requiresConfirmation'] === true,
    };
  }

  private parseTargetOS(value: unknown): 'windows' | 'linux' | 'auto' {
    if (value === 'windows' || value === 'linux') return value;
    return 'auto';
  }

  /**
   * Create a fallback response when parsing fails.
   */
  private createFallback(rawResponse: string): AIIntentResponse {
    return {
      intent: 'unknown',
      category: 'system',
      confidence: 0.1,
      targetOS: 'auto',
      parameters: { rawResponse },
      steps: [],
      voiceResponse: 'I had trouble understanding that command. Please try again.',
      isMultiStep: false,
      requiresConfirmation: false,
    };
  }
}
