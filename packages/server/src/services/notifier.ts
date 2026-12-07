import type { Exec } from '../desktop/exec.js';
import type { EventBus } from '../events.js';
import type { Announcement } from '@siri-command/shared';
import { createLogger } from '../logger.js';

const log = createLogger('notifier');

/**
 * Delivers proactive messages everywhere the user might be:
 * desktop notification, spoken announcement (voice client + dashboard), and phone push (ntfy).
 */
export class Notifier {
  constructor(
    private readonly exec: Exec,
    private readonly events: EventBus,
    private readonly assistantName: string,
    private readonly ntfyUrl?: string,
  ) {}

  async notify(text: string, kind: Announcement['kind'], urgency: 'low' | 'normal' | 'critical' = 'normal'): Promise<void> {
    this.events.announce(text, kind);
    await Promise.allSettled([this.desktop(text, urgency), this.push(text, urgency)]);
  }

  private async desktop(text: string, urgency: string): Promise<void> {
    try {
      await this.exec.run('notify-send', ['-a', this.assistantName, '-u', urgency, this.assistantName, text], { timeoutMs: 5000 });
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'Desktop notification failed');
    }
  }

  private async push(text: string, urgency: string): Promise<void> {
    if (!this.ntfyUrl) return;
    try {
      const res = await fetch(this.ntfyUrl, {
        method: 'POST',
        body: text,
        headers: { Title: this.assistantName, Priority: urgency === 'critical' ? 'urgent' : 'default' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) log.warn({ status: res.status }, 'ntfy push failed');
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'ntfy push failed');
    }
  }
}
