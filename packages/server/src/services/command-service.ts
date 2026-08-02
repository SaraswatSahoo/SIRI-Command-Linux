import { v4 as uuidv4 } from 'uuid';
import type {
  CommandRequest,
  CommandResponse,
  CommandResult,
  CommandStatus,
} from '@siri-command/shared';
import type { AIEngine, AIEngineContext } from '../ai/engine.js';
import type { CommandHistoryRepository } from '../database/repositories/command-history.js';
import type { PluginManager } from '../plugins/manager.js';
import type { PluginRegistry } from '../plugins/registry.js';
import type { PlatformDetails } from '../utils/platform.js';
import { createLogger } from '../utils/logger.js';
import type { Server as SocketIOServer } from 'socket.io';

const logger = createLogger('command-service');

/**
 * CommandService orchestrates the full command processing pipeline:
 * 1. Log command to history
 * 2. Send to AI engine for intent extraction
 * 3. Route to plugin manager for execution
 * 4. Update history with result
 * 5. Emit WebSocket events
 * 6. Return response with voice message
 */
export class CommandService {
  private io: SocketIOServer | null = null;

  constructor(
    private readonly aiEngine: AIEngine,
    private readonly historyRepo: CommandHistoryRepository,
    private readonly pluginManager: PluginManager,
    private readonly pluginRegistry: PluginRegistry,
    private readonly platform: PlatformDetails,
  ) {}

  /** Set the WebSocket server for real-time event emission. */
  setWebSocket(io: SocketIOServer): void {
    this.io = io;
  }

  /**
   * Process a natural language command through the full pipeline.
   */
  async processCommand(request: CommandRequest): Promise<CommandResponse> {
    const id = `cmd_${uuidv4().replace(/-/g, '').substring(0, 12)}`;
    const startTime = Date.now();
    const source = request.source || 'shortcut';

    logger.info({ id, command: request.command, source }, 'Processing command');

    // 1. Create history entry
    this.historyRepo.create({
      id,
      command: request.command,
      source,
      targetOS: request.targetOS || 'auto',
      status: 'pending',
      voiceResponse: '',
      result: null,
      executionTimeMs: 0,
      completedAt: null,
      createdAt: new Date().toISOString(),
    });

    // Emit WebSocket: command started
    this.emit('command:started', { id, command: request.command });

    try {
      // 2. Build context for AI engine
      const capabilities = this.pluginRegistry.getAllCapabilities();
      const recentCommands = this.historyRepo.getRecent(5).map((h) => h.command);

      const aiContext: AIEngineContext = {
        capabilities,
        os: this.platform.os,
        desktopEnvironment: this.platform.desktopEnvironment,
        displayServer: this.platform.displayServer,
        recentCommands,
      };

      // 3. Get AI intent
      this.emit('command:progress', { id, message: 'Analyzing command...', percent: 20 });
      const intent = await this.aiEngine.processCommand(request.command, aiContext);

      logger.info(
        { id, intent: intent.intent, steps: intent.steps.length, confidence: intent.confidence },
        'Intent resolved',
      );

      if (intent.confidence < 0.3) {
        const response = this.createResponse(id, 'error', startTime, {
          success: false,
          error: 'Low confidence — could not understand the command',
          logs: ['AI confidence too low: ' + intent.confidence],
        }, intent.voiceResponse || "I'm not sure what you want me to do. Could you rephrase that?");
        this.historyRepo.update(id, { status: 'error', voiceResponse: response.voiceResponse, completedAt: new Date().toISOString(), executionTimeMs: Date.now() - startTime });
        return response;
      }

      // 4. Execute plugin actions
      this.emit('command:progress', { id, message: 'Executing...', percent: 50 });
      const logs: string[] = [];
      let lastResult: unknown = null;
      let allSuccess = true;

      for (const step of intent.steps) {
        try {
          logger.info({ id, plugin: step.plugin, action: step.action }, 'Executing step');
          logs.push(`[${step.plugin}] ${step.description || step.action}`);

          const result = await this.pluginManager.executeAction(
            step.plugin,
            step.action,
            // @ts-ignore
            step.params,
          );

          if (result.success) {
            logs.push(`  ✓ ${result.voiceResponse}`);
            lastResult = result.data;
          } else {
            logs.push(`  ✗ ${result.error ?? 'Unknown error'}`);
            allSuccess = false;
          }

          if (result.logs) {
            logs.push(...result.logs.map((l) => `  ${l}`));
          }
        } catch (stepError) {
          const errorMsg = stepError instanceof Error ? stepError.message : String(stepError);
          logs.push(`  ✗ Error: ${errorMsg}`);
          allSuccess = false;
          logger.error({ id, step: step.action, error: stepError }, 'Step execution failed');
        }
      }

      // 5. Build result
      const commandResult: CommandResult = {
        success: allSuccess,
        data: lastResult,
        logs,
      };

      const status: CommandStatus = allSuccess ? 'success' : 'error';
      const voiceResponse = intent.voiceResponse || (allSuccess ? 'Done' : 'Some steps failed');

      // 6. Update history
      const executionTimeMs = Date.now() - startTime;
      this.historyRepo.update(id, {
        status,
        voiceResponse,
        result: commandResult,
        completedAt: new Date().toISOString(),
        executionTimeMs,
      });

      // 7. Create and emit response
      const response = this.createResponse(id, status, startTime, commandResult, voiceResponse);
      this.emit('command:completed', { id, result: response });

      logger.info({ id, status, executionTimeMs }, 'Command completed');
      return response;
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      const executionTimeMs = Date.now() - startTime;

      logger.error({ id, error, executionTimeMs }, 'Command processing failed');

      const commandResult: CommandResult = {
        success: false,
        error: errorMsg,
        logs: [`Error: ${errorMsg}`],
      };

      this.historyRepo.update(id, {
        status: 'error',
        voiceResponse: 'Sorry, something went wrong.',
        result: commandResult,
        completedAt: new Date().toISOString(),
        executionTimeMs,
      });

      const response = this.createResponse(id, 'error', startTime, commandResult, 'Sorry, something went wrong processing your command.');
      this.emit('command:error', { id, error: errorMsg });

      return response;
    }
  }

  private createResponse(
    id: string,
    status: CommandStatus,
    startTime: number,
    result: CommandResult,
    voiceResponse: string,
  ): CommandResponse {
    return {
      id,
      status,
      voiceResponse,
      result,
      executionTimeMs: Date.now() - startTime,
      timestamp: new Date().toISOString(),
    };
  }

  private emit(event: string, data: unknown): void {
    if (this.io) {
      this.io.emit(event, data);
    }
  }
}
