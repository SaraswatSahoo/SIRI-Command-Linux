import { z } from 'zod';
import { defineTool, ToolError, type ToolContext } from './types.js';
import { collectMetrics, readBattery, acOnline } from '../services/metrics.js';
import { createLogger } from '../logger.js';

const group = 'System & power';
const log = createLogger('power');

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1)} GB`;

function formatUptime(s: number): string {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return [d && `${d}d`, h && `${h}h`, `${m}m`].filter(Boolean).join(' ');
}

/** Power actions run shortly after replying, so Siri/voice gets the answer before the machine goes away. */
const POWER_DELAY_MS = 4000;

function deferred(ctx: ToolContext, label: string, fn: () => Promise<unknown>): void {
  setTimeout(() => {
    fn().catch((err: Error) => {
      log.error({ err: err.message }, `${label} failed`);
      void ctx.exec.run('notify-send', ['-u', 'critical', ctx.config.ASSISTANT_NAME, `${label} failed: ${err.message}`]).catch(() => {});
    });
  }, POWER_DELAY_MS).unref();
}

export const systemTools = [
  defineTool({
    name: 'get_system_status',
    group,
    description: 'Battery, charging, CPU load, memory, disk space, CPU temperature and uptime of this computer.',
    input: z.object({}),
    risk: 'safe',
    async run() {
      const m = await collectMetrics();
      const bat = readBattery();
      const ac = acOnline();
      const lines = [
        bat
          ? `Battery ${bat.percent}%, ${bat.charging ? 'charging' : bat.full ? 'full' : ac ? 'plugged in, not charging' : 'on battery'}.`
          : 'No battery (desktop machine).',
        `CPU load ${m.cpu}%${m.temperature ? `, temperature ${m.temperature}°C` : ''}.`,
        `Memory ${gb(m.memory.used)} of ${gb(m.memory.total)} used (${m.memory.percent}%).`,
        `Disk ${gb(m.disk.used)} of ${gb(m.disk.total)} used (${m.disk.percent}%).`,
        `Up for ${formatUptime(m.uptimeSeconds)}.`,
      ];
      return lines.join('\n');
    },
  }),

  defineTool({
    name: 'power_action',
    group,
    description:
      'Lock the screen, suspend (sleep), hibernate, log out, reboot or shut down this computer. ' +
      'Everything except lock asks the user to confirm first.',
    input: z.object({ action: z.enum(['lock', 'suspend', 'hibernate', 'logout', 'reboot', 'shutdown']) }),
    risk: (i) => (i.action === 'lock' ? 'safe' : 'confirm'),
    describe: (i) =>
      ({
        lock: 'lock the screen',
        suspend: 'put the computer to sleep',
        hibernate: 'hibernate the computer',
        logout: 'log you out (unsaved work in open apps may be lost)',
        reboot: 'restart the computer',
        shutdown: 'shut down the computer',
      })[i.action],
    async run({ action }, ctx) {
      switch (action) {
        case 'lock': {
          if (ctx.exec.has('hyprlock')) {
            const running = await ctx.exec.run('pgrep', ['-x', 'hyprlock'], { allowFail: true, timeoutMs: 3000 });
            if (running.code !== 0) await ctx.exec.launch('hyprlock', []);
          } else {
            await ctx.exec.run('loginctl', ['lock-session'], { timeoutMs: 5000 });
          }
          return 'Screen locked.';
        }
        case 'suspend':
          deferred(ctx, 'Suspend', () => ctx.exec.run('systemctl', ['suspend'], { timeoutMs: 15_000 }));
          return 'Going to sleep in a few seconds.';
        case 'hibernate':
          deferred(ctx, 'Hibernate', () => ctx.exec.run('systemctl', ['hibernate'], { timeoutMs: 15_000 }));
          return 'Hibernating in a few seconds.';
        case 'reboot':
          deferred(ctx, 'Reboot', () => ctx.exec.run('systemctl', ['reboot'], { timeoutMs: 15_000 }));
          return 'Restarting in a few seconds.';
        case 'shutdown':
          deferred(ctx, 'Shutdown', () => ctx.exec.run('systemctl', ['poweroff'], { timeoutMs: 15_000 }));
          return 'Shutting down in a few seconds.';
        case 'logout': {
          const viaUwsm = ctx.exec.has('uwsm');
          deferred(ctx, 'Logout', () =>
            viaUwsm ? ctx.exec.run('uwsm', ['stop'], { timeoutMs: 15_000 }) : ctx.exec.run('hyprctl', ['dispatch', 'exit'], { timeoutMs: 5000 }),
          );
          return 'Logging out in a few seconds.';
        }
        default:
          throw new ToolError('Unknown power action.');
      }
    },
  }),
];
