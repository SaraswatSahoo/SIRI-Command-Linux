import { randomUUID } from 'node:crypto';
import type { CommandRequest, CommandResponse, CommandSource } from '@siri-command/shared';
import type { AgentResult } from '../agent/agent.js';
import type { Brain } from '../agent/brain.js';
import type { EventBus } from '../events.js';
import type { HistoryStore } from './history.js';
import { stripWakeWord } from '../agent/text.js';
import { createLogger } from '../logger.js';

const log = createLogger('commands');

export const SOURCES: CommandSource[] = ['siri', 'voice', 'dashboard', 'api'];

export class CommandService {
  constructor(
    private readonly agent: Brain,
    private readonly history: HistoryStore,
    private readonly events: EventBus,
    private readonly assistantName: string,
  ) {}

  /** Dashboard "Run" button: runs a routine immediately (the click is the approval). */
  async runRoutineDirect(name: string): Promise<CommandResponse> {
    const started = Date.now();
    const id = `cmd_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const command = `Run routine "${name}"`;
    this.events.emit('command:started', { id, sessionId: 'dashboard', command, source: 'dashboard' });
    const onAction = (action: CommandResponse['actions'][number]) => this.events.emit('command:action', { id, action });
    const result = await this.agent.runToolDirect('dashboard', 'run_routine', { name }, onAction);
    return this.finish(id, 'dashboard', 'dashboard', command, started, result);
  }

  /** `internalSource` is for JARVIS's own requests (schedules); API callers can't set it. */
  async process(req: CommandRequest, internalSource?: CommandSource): Promise<CommandResponse> {
    const started = Date.now();
    const id = `cmd_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const source: CommandSource = internalSource ?? (req.source && SOURCES.includes(req.source) ? req.source : 'api');
    const sessionId = (req.sessionId?.trim() || source).slice(0, 64);
    const command = stripWakeWord(req.command ?? '', this.assistantName).slice(0, 4000);

    this.events.emit('command:started', { id, sessionId, command, source });
    log.info({ id, sessionId, source, command }, 'Command received');

    const onAction = (action: CommandResponse['actions'][number]) => this.events.emit('command:action', { id, action });
    const onToolStart = (tool: string) => this.events.emit('command:tool', { id, tool });
    const result = await this.agent.handle({ text: command, sessionId, source, confirm: req.confirm, onAction, onToolStart }).catch((err: Error) => {
      log.error({ err }, 'Agent threw');
      const fallback: AgentResult = { reply: 'Something went wrong on my side. Please try again.', status: 'error', actions: [], handledBy: 'none' };
      return fallback;
    });

    return this.finish(id, sessionId, source, command, started, result);
  }

  private finish(id: string, sessionId: string, source: CommandSource, command: string, started: number, result: AgentResult): CommandResponse {
    const response: CommandResponse = {
      id,
      sessionId,
      status: result.status,
      reply: result.reply,
      voiceResponse: result.reply,
      awaitingConfirmation: result.status === 'awaiting_confirmation',
      ...(result.confirmation ? { confirmation: result.confirmation } : {}),
      actions: result.actions,
      handledBy: result.handledBy,
      executionTimeMs: Date.now() - started,
      timestamp: new Date().toISOString(),
    };
    try {
      this.history.record(command, source, response);
      for (const a of response.actions) this.history.audit(sessionId, a);
    } catch (err) {
      log.error({ err }, 'Failed to save history');
    }
    this.events.emit('command:completed', response);
    log.info({ id, status: response.status, ms: response.executionTimeMs, actions: response.actions.length }, response.reply);
    return response;
  }
}
