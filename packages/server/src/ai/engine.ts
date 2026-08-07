import type { AIIntentResponse, PluginCapability } from '@siri-command/shared';
import type { IAIProvider } from '../core/interfaces/ai-provider.js';
import { PromptBuilder } from './prompt-builder.js';
import type { PromptContext } from './prompt-builder.js';
import { IntentParser } from './intent-parser.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('ai-engine');

/**
 * AI Engine — the core intelligence layer.
 * Takes natural language commands, processes them through an LLM provider,
 * and returns structured intent responses for plugin execution.
 * Includes robust rule-based fallback matching if the LLM provider is unavailable or fails.
 */
export class AIEngine {
  private readonly promptBuilder: PromptBuilder;
  private readonly intentParser: IntentParser;

  constructor(private readonly provider: IAIProvider) {
    this.promptBuilder = new PromptBuilder();
    this.intentParser = new IntentParser();
  }

  /**
   * Process a natural language command and return structured intent.
   *
   * @param command - The raw natural language command from the user
   * @param context - System context including capabilities, OS, and recent history
   * @returns Parsed and validated AI intent response
   */
  async processCommand(
    command: string,
    context: AIEngineContext,
  ): Promise<AIIntentResponse> {
    const startTime = Date.now();

    logger.info({ command }, 'Processing command');

    // Build the prompt context
    const promptContext: PromptContext = {
      capabilities: context.capabilities,
      os: context.os,
      desktopEnvironment: context.desktopEnvironment,
      displayServer: context.displayServer,
      recentCommands: context.recentCommands,
      workflows: context.workflows,
    };

    const systemPrompt = this.promptBuilder.buildSystemPrompt(promptContext);
    const userPrompt = this.promptBuilder.buildUserPrompt(command);

    try {
      // Send to AI provider
      const rawResponse = await this.provider.generateIntent(systemPrompt, userPrompt);

      // Parse the response
      const intent = this.intentParser.parse(rawResponse);

      const elapsedMs = Date.now() - startTime;
      logger.info(
        {
          command,
          intent: intent.intent,
          category: intent.category,
          confidence: intent.confidence,
          steps: intent.steps.length,
          elapsedMs,
        },
        'Command processed successfully via AI',
      );

      return intent;
    } catch (error) {
      const elapsedMs = Date.now() - startTime;
      logger.warn({ error, command, elapsedMs }, 'AI LLM request failed, evaluating rule-based fallback');

      // Attempt fallback intent matching
      const fallbackIntent = this.matchFallbackRule(command, context.os);
      if (fallbackIntent) {
        logger.info({ command, intent: fallbackIntent.intent }, 'Fallback rule matched successfully');
        return fallbackIntent;
      }

      // Return a graceful failure if no fallback matches
      return {
        intent: 'error',
        category: 'system',
        confidence: 0,
        targetOS: 'auto',
        parameters: { error: String(error) },
        steps: [],
        voiceResponse: 'Sorry, I had trouble processing that command. Please try again.',
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }
  }

  /**
   * Comprehensive rule-based pattern matching fallback for voice commands when AI provider is unavailable.
   */
  private matchFallbackRule(command: string, os: string): AIIntentResponse | null {
    const lower = command.toLowerCase().trim();

    // 1. Play Music / Song Rule (e.g. "Play Afreen Afreen", "Play lofi", "Play music")
    if (lower.startsWith('play ') || lower.includes('play song') || lower.includes('play music')) {
      const song = lower.replace(/^play\s+/i, '').replace(/music|song|on youtube/gi, '').trim() || 'lofi music';
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(song)}`;
      return {
        intent: 'browser_navigate',
        category: 'browser',
        confidence: 0.95,
        targetOS: 'auto',
        parameters: { url },
        steps: [
          {
            plugin: 'browser',
            action: 'browser_navigate',
            params: { url },
            description: `Play ${song} on YouTube`,
            order: 1,
          },
        ],
        voiceResponse: `Playing ${song} on YouTube`,
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 2. Open YouTube / Specific Site
    if (lower.includes('youtube')) {
      return {
        intent: 'browser_navigate',
        category: 'browser',
        confidence: 0.95,
        targetOS: 'auto',
        parameters: { url: 'https://youtube.com' },
        steps: [
          {
            plugin: 'browser',
            action: 'browser_navigate',
            params: { url: 'https://youtube.com' },
            description: 'Open YouTube',
            order: 1,
          },
        ],
        voiceResponse: 'Opening YouTube',
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 3. System Power Controls (Shutdown, Restart, Sleep, Suspend, Logout)
    if (
      lower.includes('shutdown') ||
      lower.includes('shut down') ||
      lower.includes('turn off') ||
      lower.includes('power off') ||
      lower.includes('restart') ||
      lower.includes('reboot') ||
      lower.includes('suspend') ||
      lower.includes('sleep')
    ) {
      const plugin = os === 'windows' ? 'windows' : 'linux';
      let action = os === 'windows' ? 'win_shutdown' : 'linux_shutdown';
      let voice = 'Shutting down your computer';

      if (lower.includes('restart') || lower.includes('reboot')) {
        action = os === 'windows' ? 'win_restart' : 'linux_restart';
        voice = 'Restarting your computer';
      } else if (lower.includes('suspend') || lower.includes('sleep')) {
        action = os === 'windows' ? 'win_sleep' : 'linux_suspend';
        voice = 'Putting your computer to sleep';
      }

      return {
        intent: action,
        category: 'system',
        confidence: 0.95,
        targetOS: os as any,
        parameters: {},
        steps: [
          {
            plugin,
            action,
            params: {},
            description: voice,
            order: 1,
          },
        ],
        voiceResponse: voice,
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 4. Open App / Website Rule (e.g. "Open Brave", "Open Chrome", "Open Code", "Open VS Code")
    if (lower.startsWith('open ') || lower.startsWith('launch ')) {
      const target = lower.replace(/^open\s+|^launch\s+/i, '').replace(/on|laptop|desktop|my/gi, '').trim();
      if (target) {
        let url = '';
        if (target.includes('brave')) url = 'https://brave.com';
        else if (target.includes('chrome')) url = 'https://google.com';
        else if (target.includes('github')) url = 'https://github.com';
        else if (target.includes('google')) url = 'https://google.com';

        if (url) {
          return {
            intent: 'browser_navigate',
            category: 'browser',
            confidence: 0.9,
            targetOS: 'auto',
            parameters: { url },
            steps: [
              {
                plugin: 'browser',
                action: 'browser_navigate',
                params: { url },
                description: `Open ${target}`,
                order: 1,
              },
            ],
            voiceResponse: `Opening ${target}`,
            isMultiStep: false,
            requiresConfirmation: false,
          };
        }

        const plugin = os === 'windows' ? 'windows' : 'linux';
        const action = os === 'windows' ? 'win_launch_app' : 'linux_launch_app';
        return {
          intent: action,
          category: 'system',
          confidence: 0.85,
          targetOS: os as any,
          parameters: { app: target },
          steps: [
            {
              plugin,
              action,
              params: { app: target },
              description: `Launch ${target}`,
              order: 1,
            },
          ],
          voiceResponse: `Opening ${target}`,
          isMultiStep: false,
          requiresConfirmation: false,
        };
      }
    }

    // 5. Lock Screen
    if (lower.includes('lock') && (lower.includes('screen') || lower.includes('laptop') || lower.includes('computer'))) {
      const plugin = os === 'windows' ? 'windows' : 'linux';
      const action = os === 'windows' ? 'win_lock' : 'linux_lock_screen';
      return {
        intent: action,
        category: 'system',
        confidence: 0.95,
        targetOS: os as any,
        parameters: {},
        steps: [
          {
            plugin,
            action,
            params: {},
            description: 'Lock screen',
            order: 1,
          },
        ],
        voiceResponse: 'Locking your laptop screen',
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 6. Volume & Mute Controls
    if (lower.includes('volume') || lower.includes('mute') || lower.includes('sound')) {
      const plugin = os === 'windows' ? 'windows' : 'linux';
      let action = os === 'windows' ? 'win_volume_up' : 'linux_volume_up';
      let voice = 'Increasing volume';

      if (lower.includes('down') || lower.includes('lower') || lower.includes('decrease')) {
        action = os === 'windows' ? 'win_volume_down' : 'linux_volume_down';
        voice = 'Decreasing volume';
      } else if (lower.includes('mute')) {
        action = os === 'windows' ? 'win_volume_mute' : 'linux_mute_toggle';
        voice = 'Toggling mute';
      }

      return {
        intent: action,
        category: 'system',
        confidence: 0.9,
        targetOS: os as any,
        parameters: {},
        steps: [
          {
            plugin,
            action,
            params: {},
            description: voice,
            order: 1,
          },
        ],
        voiceResponse: voice,
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 7. Search Query
    if (lower.includes('search') || lower.includes('google')) {
      const query = lower.replace(/search|google|for|on|youtube/gi, '').trim() || 'React';
      const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
      return {
        intent: 'browser_search',
        category: 'browser',
        confidence: 0.9,
        targetOS: 'auto',
        parameters: { query },
        steps: [
          {
            plugin: 'browser',
            action: 'browser_navigate',
            params: { url },
            description: `Search Google for ${query}`,
            order: 1,
          },
        ],
        voiceResponse: `Searching for ${query}`,
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 8. Git Pull / Developer Actions
    if (lower.includes('git') || lower.includes('repository') || lower.includes('repo')) {
      return {
        intent: 'dev_git_pull',
        category: 'dev-tools',
        confidence: 0.9,
        targetOS: 'auto',
        parameters: {},
        steps: [
          {
            plugin: 'dev-tools',
            action: 'dev_git_pull',
            params: {},
            description: 'Pull latest git repository changes',
            order: 1,
          },
        ],
        voiceResponse: 'Pulling latest repository changes',
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 9. Battery Status
    if (lower.includes('battery')) {
      const plugin = os === 'windows' ? 'windows' : 'linux';
      const action = os === 'windows' ? 'win_get_battery' : 'linux_get_battery';
      return {
        intent: action,
        category: 'system',
        confidence: 0.9,
        targetOS: os as any,
        parameters: {},
        steps: [
          {
            plugin,
            action,
            params: {},
            description: 'Check battery status',
            order: 1,
          },
        ],
        voiceResponse: 'Checking battery status',
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 10. Brightness Control
    if (lower.includes('brightness')) {
      const plugin = os === 'windows' ? 'windows' : 'linux';
      const action = os === 'windows' ? 'win_brightness_set' : 'linux_brightness_set';
      let level = 50; // default middle
      
      if (lower.includes('max') || lower.includes('100')) level = 100;
      else if (lower.includes('min') || lower.includes('zero') || lower.includes('0')) level = 0;
      
      return {
        intent: action,
        category: 'system',
        confidence: 0.9,
        targetOS: os as any,
        parameters: { level },
        steps: [
          {
            plugin,
            action,
            params: { level },
            description: `Set brightness to ${level}%`,
            order: 1,
          },
        ],
        voiceResponse: `Setting brightness to ${level}%`,
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 11. Home Assistant Toggle Light
    if (lower.includes('turn on light') || lower.includes('turn off light') || lower.includes('toggle light') || lower.includes('lights')) {
      // In a real fallback, we might not know the entity ID, so this is just an example fallback
      const state = lower.includes('on') ? 'on' : 'off';
      return {
        intent: 'hass_set_light',
        category: 'home-assistant',
        confidence: 0.8,
        targetOS: 'auto',
        parameters: { entity_id: 'light.main', state },
        steps: [
          {
            plugin: 'home-assistant-plugin',
            action: 'hass_set_light',
            params: { entity_id: 'light.main', state },
            description: `Turn ${state} main light`,
            order: 1,
          },
        ],
        voiceResponse: `Turning ${state} the lights`,
        isMultiStep: false,
        requiresConfirmation: false,
      };
    }

    // 12. Minimize All Windows
    if (lower.includes('minimize all') || lower.includes('show desktop')) {
      if (os === 'windows') {
        return {
          intent: 'win_minimize_all',
          category: 'system',
          confidence: 0.95,
          targetOS: 'windows',
          parameters: {},
          steps: [
            {
              plugin: 'windows',
              action: 'win_minimize_all',
              params: {},
              description: 'Minimize all windows',
              order: 1,
            }
          ],
          voiceResponse: 'Minimizing all windows',
          isMultiStep: false,
          requiresConfirmation: false,
        };
      }
    }

    return null;
  }

  /**
   * Get the name of the current AI provider.
   */
  getProviderName(): string {
    return this.provider.name;
  }
}

export interface AIEngineContext {
  capabilities: PluginCapability[];
  os: string;
  desktopEnvironment: string;
  displayServer?: string;
  recentCommands?: string[];
  workflows?: Array<{ name: string; triggers: string[] }>;
}
