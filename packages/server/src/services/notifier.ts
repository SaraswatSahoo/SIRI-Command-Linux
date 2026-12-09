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
  /** Set once presence tracking starts: when away, messages go to the phone and are recapped on return. */
  presence: { away: boolean } | null = null;
  private missed: string[] = [];

  constructor(
    private readonly exec: Exec,
    private readonly events: EventBus,
    private readonly assistantName: string,
    private readonly ntfyUrl?: string,
  ) {}

  get phoneConfigured(): boolean {
    return Boolean(this.ntfyUrl);
  }

  async notify(text: string, kind: Announcement['kind'], urgency: 'low' | 'normal' | 'critical' = 'normal'): Promise<void> {
    if (this.presence?.away) {
      // Nobody is at the laptop to hear it: send it to the phone and keep it for the welcome-back recap.
      this.missed = [...this.missed, text].slice(-10);
      await Promise.allSettled([this.desktop(text, urgency), this.push(text, urgency)]);
      return;
    }
    this.events.announce(text, kind);
    // At the laptop: the phone only gets urgent things.
    await Promise.allSettled([this.desktop(text, urgency), urgency === 'critical' ? this.push(text, urgency) : Promise.resolve()]);
  }

  /** Spoken recap of what was announced while the user was away (then cleared). */
  welcomeBack(): string | null {
    if (!this.missed.length) return null;
    const items = this.missed;
    this.missed = [];
    const text = items.length === 1 ? `Welcome back. While you were away: ${items[0]}` : `Welcome back. While you were away, ${items.length} things happened. ${items.join(' ')}`;
    this.events.announce(text, 'info');
    return text;
  }

  /** Sends a file (e.g. a screenshot) to the phone. */
  async pushFile(title: string, body: Buffer, filename: string): Promise<boolean> {
    if (!this.ntfyUrl) return false;
    try {
      const res = await fetch(this.ntfyUrl, {
        method: 'PUT',
        body: new Uint8Array(body),
        headers: { Title: title, Filename: filename },
        signal: AbortSignal.timeout(20_000),
      });
      return res.ok;
    } catch {
      return false;
    }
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
