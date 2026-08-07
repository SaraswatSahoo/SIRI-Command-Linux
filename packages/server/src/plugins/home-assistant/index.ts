import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';
import type { PluginMetadata, PluginCapability, PluginHealthStatus, ExecutionResult } from '@siri-command/shared';
import { createLogger } from '../../utils/logger.js';

const logger = createLogger('home-assistant');

export class HomeAssistantPlugin implements IPlugin {
  public readonly metadata: PluginMetadata = {
    id: 'home-assistant-plugin',
    name: 'Home Assistant',
    version: '1.0.0',
    description: 'Control smart home devices via Home Assistant API',
  };

  public readonly capabilities: PluginCapability[] = [
    { name: 'hass_toggle_light', description: 'Toggle a light on or off' },
    { name: 'hass_set_light', description: 'Set light state and brightness' },
    { name: 'hass_run_script', description: 'Run a Home Assistant script' },
    { name: 'hass_get_state', description: 'Get the state of an entity' }
  ];

  private baseUrl: string = '';
  private token: string = '';

  async initialize(context: PluginContext): Promise<void> {
    this.baseUrl = process.env.HASS_URL || '';
    this.token = process.env.HASS_TOKEN || '';
    
    if (!this.baseUrl || !this.token) {
      logger.warn('Home Assistant plugin initialized but HASS_URL or HASS_TOKEN is missing from environment variables.');
    } else {
      logger.info('Home Assistant plugin initialized');
    }
  }

  private async callApi(endpoint: string, method: string = 'GET', body?: any): Promise<any> {
    if (!this.baseUrl || !this.token) {
      throw new Error('Home Assistant configuration (HASS_URL, HASS_TOKEN) is missing.');
    }

    const base = this.baseUrl.endsWith('/') ? this.baseUrl.slice(0, -1) : this.baseUrl;
    const url = `${base}/api${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    
    const headers: Record<string, string> = {
      'Authorization': `Bearer ${this.token}`,
      'Content-Type': 'application/json',
    };

    const response = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      throw new Error(`Home Assistant API error: ${response.status} ${response.statusText}`);
    }

    return response.json();
  }

  async execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult> {
    try {
      switch (action) {
        case 'hass_toggle_light': {
          const entityId = params.entity_id as string;
          if (!entityId) throw new Error('entity_id is required');
          await this.callApi('/services/light/toggle', 'POST', { entity_id: entityId });
          break;
        }
        case 'hass_set_light': {
          const entityId = params.entity_id as string;
          const state = params.state as string; // 'on' or 'off'
          const brightness = params.brightness as number;
          
          if (!entityId) throw new Error('entity_id is required');
          const service = state === 'off' ? 'turn_off' : 'turn_on';
          const payload: any = { entity_id: entityId };
          if (service === 'turn_on' && brightness !== undefined) {
            payload.brightness_pct = brightness;
          }
          
          await this.callApi(`/services/light/${service}`, 'POST', payload);
          break;
        }
        case 'hass_run_script': {
          const entityId = params.entity_id as string;
          if (!entityId) throw new Error('entity_id is required');
          await this.callApi(`/services/script/${entityId.replace('script.', '')}`, 'POST', {});
          break;
        }
        case 'hass_get_state': {
          const entityId = params.entity_id as string;
          if (!entityId) throw new Error('entity_id is required');
          const data = await this.callApi(`/states/${entityId}`, 'GET');
          return { success: true, data };
        }
        default: 
          return { success: false, error: 'Unknown action' };
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async healthCheck(): Promise<PluginHealthStatus> {
    if (!this.baseUrl || !this.token) {
      return { status: 'error', message: 'Missing HASS_URL or HASS_TOKEN' };
    }
    try {
      await this.callApi('/config');
      return { status: 'healthy' };
    } catch (e) {
      return { status: 'error', message: e instanceof Error ? e.message : 'Unknown error' };
    }
  }

  async shutdown(): Promise<void> {}
}
