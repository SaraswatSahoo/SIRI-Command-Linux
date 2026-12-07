import { z } from 'zod';
import { defineTool, ToolError, type ToolContext } from './types.js';

const group = 'Smart home';

interface HassState {
  entity_id: string;
  state: string;
  attributes: { friendly_name?: string; unit_of_measurement?: string; [k: string]: unknown };
}

async function hass<T>(ctx: ToolContext, path: string, init?: { method: 'POST'; body: unknown }): Promise<T> {
  const base = ctx.config.HASS_URL!.replace(/\/+$/, '');
  let res: Response;
  try {
    res = await fetch(`${base}/api${path}`, {
      method: init?.method ?? 'GET',
      headers: { Authorization: `Bearer ${ctx.config.HASS_TOKEN}`, 'Content-Type': 'application/json' },
      body: init ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw new ToolError(`Can't reach Home Assistant at ${base}: ${(err as Error).message}`);
  }
  if (res.status === 401) throw new ToolError('Home Assistant rejected the token (HASS_TOKEN).');
  if (res.status === 404) throw new ToolError('Home Assistant says that entity or service does not exist.');
  if (!res.ok) throw new ToolError(`Home Assistant error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

const describeState = (s: HassState) =>
  `${s.entity_id} (${s.attributes.friendly_name ?? s.entity_id}): ${s.state}${s.attributes.unit_of_measurement ? ` ${s.attributes.unit_of_measurement}` : ''}`;

/** Services that open, unlock or disarm things in the physical world need a yes first. */
const SENSITIVE_DOMAINS = new Set(['lock', 'alarm_control_panel', 'cover', 'garage_door', 'valve', 'siren']);

const available = ({ config }: Pick<ToolContext, 'config'>) => Boolean(config.HASS_URL && config.HASS_TOKEN);

export const homeAssistantTools = [
  defineTool({
    name: 'ha_find_entities',
    group,
    description: 'Find smart-home devices (Home Assistant entities) by name or room, with their current state. Call this to get entity_ids.',
    input: z.object({ query: z.string().max(100).default(''), domain: z.string().regex(/^[a-z_]*$/).default('').describe('e.g. light, switch, climate, media_player') }),
    risk: 'safe',
    available,
    async run({ query, domain }, ctx) {
      const states = await hass<HassState[]>(ctx, '/states');
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = states.filter((s) => {
        if (domain && !s.entity_id.startsWith(`${domain}.`)) return false;
        const hay = `${s.entity_id} ${s.attributes.friendly_name ?? ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      if (!hits.length) return `No Home Assistant entities match "${query}"${domain ? ` in ${domain}` : ''}.`;
      return hits.slice(0, 30).map(describeState).join('\n') + (hits.length > 30 ? `\n…and ${hits.length - 30} more` : '');
    },
  }),

  defineTool({
    name: 'ha_get_state',
    group,
    description: 'Get the current state and attributes of one Home Assistant entity.',
    input: z.object({ entity_id: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/) }),
    risk: 'safe',
    available,
    async run({ entity_id }, ctx) {
      const s = await hass<HassState>(ctx, `/states/${entity_id}`);
      const attrs = Object.entries(s.attributes)
        .filter(([k]) => !['friendly_name', 'icon', 'entity_picture', 'supported_features'].includes(k))
        .slice(0, 15)
        .map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
      return `${describeState(s)}\n${attrs.join('\n')}`;
    },
  }),

  defineTool({
    name: 'ha_call_service',
    group,
    description:
      'Control a smart-home device through a Home Assistant service, e.g. domain "light" service "turn_on" with data {"brightness_pct": 40}, ' +
      'or "climate"/"set_temperature", "media_player"/"volume_set". Locks, alarms, garage doors and covers ask the user first.',
    input: z.object({
      domain: z.string().regex(/^[a-z_]+$/),
      service: z.string().regex(/^[a-z_]+$/),
      entity_id: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/).optional(),
      data: z.record(z.string(), z.unknown()).default({}),
    }),
    risk: (i) => (SENSITIVE_DOMAINS.has(i.domain) || /unlock|open|disarm/.test(i.service) ? 'confirm' : 'safe'),
    describe: (i) => `call ${i.domain}.${i.service}${i.entity_id ? ` on ${i.entity_id}` : ''}`,
    available,
    async run({ domain, service, entity_id, data }, ctx) {
      const changed = await hass<HassState[]>(ctx, `/services/${domain}/${service}`, {
        method: 'POST',
        body: { ...data, ...(entity_id ? { entity_id } : {}) },
      });
      const states = Array.isArray(changed) ? changed.slice(0, 5).map(describeState) : [];
      return `Done: ${domain}.${service}${entity_id ? ` on ${entity_id}` : ''}.${states.length ? `\nNow: ${states.join('; ')}` : ''}`;
    },
  }),
];
