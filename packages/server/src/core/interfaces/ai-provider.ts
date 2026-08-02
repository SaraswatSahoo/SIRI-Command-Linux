/**
 * AI Provider interface for the SIRI Command system.
 * All LLM providers must implement this interface.
 */
export interface IAIProvider {
  /** Provider name (e.g., 'gemini', 'openai', 'ollama') */
  readonly name: string;

  /**
   * Generate an intent response from a natural language command.
   * @param systemPrompt - System prompt with capabilities and context
   * @param userPrompt - User's command
   * @returns Raw string response from the LLM (expected to be JSON)
   */
  generateIntent(systemPrompt: string, userPrompt: string): Promise<string>;

  /**
   * Check if the provider is available and configured.
   */
  isAvailable(): Promise<boolean>;
}
