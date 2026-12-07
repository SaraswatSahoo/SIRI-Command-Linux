import { z } from 'zod';
import { defineTool, ToolError, type ToolContext } from './types.js';

const group = 'Network & Bluetooth';

/** Splits nmcli terse output, honouring "\:" escapes. */
export function splitNmcli(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '\\' && i + 1 < line.length) {
      cur += line[++i];
    } else if (ch === ':') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

interface BtDevice {
  mac: string;
  name: string;
}

async function btDevices(ctx: ToolContext): Promise<BtDevice[]> {
  const r = await ctx.exec.run('bluetoothctl', ['devices'], { timeoutMs: 8000 });
  return r.stdout
    .split('\n')
    .map((l) => l.match(/^Device\s+([0-9A-F:]{17})\s+(.*)$/i))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => ({ mac: m[1]!, name: m[2]!.trim() }));
}

export const networkTools = [
  defineTool({
    name: 'wifi_status',
    group,
    description: 'Whether Wi-Fi is on, which network is connected, and nearby networks with signal strength.',
    input: z.object({ rescan: z.boolean().default(false) }),
    risk: 'safe',
    async run({ rescan }, ctx) {
      const radio = await ctx.exec.run('nmcli', ['radio', 'wifi'], { timeoutMs: 5000 });
      if (radio.stdout.trim() !== 'enabled') return 'Wi-Fi is turned off.';
      const r = await ctx.exec.run('nmcli', ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'dev', 'wifi', 'list', '--rescan', rescan ? 'yes' : 'no'], { timeoutMs: 20_000 });
      const nets = r.stdout
        .split('\n')
        .filter(Boolean)
        .map(splitNmcli)
        .filter((f) => f[1]);
      const current = nets.find((f) => f[0] === '*');
      const seen = new Set<string>();
      const nearby = nets
        .filter((f) => !seen.has(f[1]!) && seen.add(f[1]!))
        .slice(0, 10)
        .map((f) => `${f[1]} (${f[2]}%${f[3] ? `, ${f[3]}` : ', open'})`);
      return `${current ? `Connected to ${current[1]} at ${current[2]}% signal.` : 'Wi-Fi is on but not connected.'}\nNearby: ${nearby.join('; ') || 'none found'}`;
    },
  }),

  defineTool({
    name: 'wifi_connect',
    group,
    description: 'Connect to a Wi-Fi network. Saved networks need no password.',
    input: z.object({ ssid: z.string().min(1).max(64), password: z.string().min(8).max(63).optional() }),
    risk: 'safe',
    async run({ ssid, password }, ctx) {
      const saved = await ctx.exec.run('nmcli', ['connection', 'up', 'id', ssid], { timeoutMs: 45_000, allowFail: true });
      if (saved.code === 0) return `Connected to ${ssid}.`;
      const args = ['dev', 'wifi', 'connect', ssid, ...(password ? ['password', password] : [])];
      const r = await ctx.exec.run('nmcli', args, { timeoutMs: 45_000, allowFail: true });
      if (r.code !== 0) {
        const msg = (r.stderr || r.stdout).replace(/^Error:\s*/, '');
        throw new ToolError(/secrets were required|password/i.test(msg) ? `${ssid} needs a password.` : `Couldn't connect to ${ssid}: ${msg}`);
      }
      return `Connected to ${ssid}.`;
    },
  }),

  defineTool({
    name: 'set_wifi',
    group,
    description: 'Turn Wi-Fi on or off. Turning it off asks first (it can cut off the phone connection to me).',
    input: z.object({ enabled: z.boolean() }),
    risk: (i) => (i.enabled ? 'safe' : 'confirm'),
    describe: () => 'turn Wi-Fi off (if you are talking to me from your phone over Wi-Fi, you will lose the connection)',
    async run({ enabled }, ctx) {
      await ctx.exec.run('nmcli', ['radio', 'wifi', enabled ? 'on' : 'off'], { timeoutMs: 10_000 });
      return `Wi-Fi turned ${enabled ? 'on' : 'off'}.`;
    },
  }),

  defineTool({
    name: 'bluetooth',
    group,
    description: 'Bluetooth: status, turn on/off, list known devices, connect or disconnect a device by name (e.g. "headphones", "airpods").',
    input: z.object({
      action: z.enum(['status', 'on', 'off', 'devices', 'connect', 'disconnect']),
      device: z.string().max(100).optional().describe('Device name words, for connect/disconnect'),
    }),
    risk: 'safe',
    async run({ action, device }, ctx) {
      switch (action) {
        case 'on':
        case 'off': {
          if (action === 'on') await ctx.exec.run('rfkill', ['unblock', 'bluetooth'], { timeoutMs: 5000, allowFail: true });
          await ctx.exec.run('bluetoothctl', ['power', action], { timeoutMs: 10_000 });
          return `Bluetooth ${action}.`;
        }
        case 'status': {
          const r = await ctx.exec.run('bluetoothctl', ['show'], { timeoutMs: 8000, allowFail: true });
          if (r.code !== 0 || !r.stdout) return 'No Bluetooth adapter found.';
          const powered = /Powered:\s*yes/.test(r.stdout);
          const devs = await btDevices(ctx);
          const connected: string[] = [];
          for (const d of devs) {
            const info = await ctx.exec.run('bluetoothctl', ['info', d.mac], { timeoutMs: 5000, allowFail: true });
            if (/Connected:\s*yes/.test(info.stdout)) connected.push(d.name);
          }
          return `Bluetooth is ${powered ? 'on' : 'off'}.${connected.length ? ` Connected: ${connected.join(', ')}.` : ' Nothing connected.'}`;
        }
        case 'devices': {
          const devs = await btDevices(ctx);
          return devs.length ? `Known devices: ${devs.map((d) => d.name).join(', ')}.` : 'No known Bluetooth devices. Pair one first in your Bluetooth settings.';
        }
        case 'connect':
        case 'disconnect': {
          if (!device) throw new ToolError('Which device?');
          const devs = await btDevices(ctx);
          const q = device.toLowerCase();
          const match = devs.find((d) => d.name.toLowerCase() === q) ?? devs.find((d) => d.name.toLowerCase().includes(q) || q.includes(d.name.toLowerCase()));
          if (!match) throw new ToolError(`No known Bluetooth device matches "${device}". Known: ${devs.map((d) => d.name).join(', ') || 'none'}.`);
          if (action === 'connect') await ctx.exec.run('bluetoothctl', ['power', 'on'], { timeoutMs: 10_000, allowFail: true });
          const r = await ctx.exec.run('bluetoothctl', [action, match.mac], { timeoutMs: 30_000, allowFail: true });
          if (!/successful/i.test(r.stdout)) throw new ToolError(`Couldn't ${action} ${match.name}: ${r.stdout.split('\n').pop() || r.stderr}`);
          return `${action === 'connect' ? 'Connected to' : 'Disconnected'} ${match.name}.`;
        }
      }
    },
  }),
];
