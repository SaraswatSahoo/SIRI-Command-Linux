import { describe, it, expect, vi, beforeEach } from 'vitest';
import { IntentParser } from '../../../src/ai/intent-parser.js';

describe('IntentParser', () => {
  let parser: IntentParser;

  beforeEach(() => {
    parser = new IntentParser();
  });

  describe('parse', () => {
    it('should parse valid JSON intent response', () => {
      const rawResponse = JSON.stringify({
        intent: 'browser_navigate',
        category: 'browser',
        confidence: 0.95,
        targetOS: 'linux',
        parameters: { url: 'https://youtube.com' },
        steps: [
          {
            plugin: 'browser',
            action: 'browser_navigate',
            params: { url: 'https://youtube.com' },
            description: 'Navigate to YouTube',
            order: 0,
          },
        ],
        voiceResponse: 'Opening YouTube',
        isMultiStep: false,
        requiresConfirmation: false,
      });

      const result = parser.parse(rawResponse);
      expect(result.intent).toBe('browser_navigate');
      expect(result.category).toBe('browser');
      expect(result.confidence).toBe(0.95);
      expect(result.steps).toHaveLength(1);
      expect(result.voiceResponse).toBe('Opening YouTube');
    });

    it('should extract JSON from markdown code blocks', () => {
      const rawResponse = '```json\n{"intent":"linux_launch_app","category":"system","confidence":0.9,"targetOS":"linux","parameters":{"app":"code"},"steps":[{"plugin":"linux","action":"linux_launch_app","params":{"app":"code"},"description":"Launch VS Code","order":0}],"voiceResponse":"Opening VS Code","isMultiStep":false,"requiresConfirmation":false}\n```';

      const result = parser.parse(rawResponse);
      expect(result.intent).toBe('linux_launch_app');
      expect(result.confidence).toBe(0.9);
    });

    it('should create a single step from intent when steps array is missing', () => {
      const rawResponse = JSON.stringify({
        intent: 'linux_volume_up',
        category: 'system',
        confidence: 0.85,
        targetOS: 'linux',
        parameters: { amount: 10 },
        voiceResponse: 'Increasing volume',
      });

      const result = parser.parse(rawResponse);
      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]?.action).toBe('linux_volume_up');
    });

    it('should return fallback for invalid input', () => {
      const result = parser.parse('This is not JSON at all');
      expect(result.intent).toBe('unknown');
      expect(result.confidence).toBeLessThan(0.5);
      expect(result.voiceResponse).toContain('trouble');
    });

    it('should handle multi-step commands', () => {
      const rawResponse = JSON.stringify({
        intent: 'workflow_coding_mode',
        category: 'workflow',
        confidence: 0.92,
        targetOS: 'linux',
        parameters: {},
        steps: [
          { plugin: 'linux', action: 'linux_launch_app', params: { app: 'code' }, description: 'Open VS Code', order: 0 },
          { plugin: 'browser', action: 'browser_navigate', params: { url: 'https://github.com' }, description: 'Open GitHub', order: 1 },
          { plugin: 'dev-tools', action: 'dev_open_terminal', params: {}, description: 'Open terminal', order: 2 },
        ],
        voiceResponse: 'Setting up your coding workspace',
        isMultiStep: true,
        requiresConfirmation: false,
      });

      const result = parser.parse(rawResponse);
      expect(result.isMultiStep).toBe(true);
      expect(result.steps).toHaveLength(3);
      expect(result.steps[0]?.action).toBe('linux_launch_app');
      expect(result.steps[2]?.action).toBe('dev_open_terminal');
    });

    it('should normalize targetOS values', () => {
      const rawResponse = JSON.stringify({
        intent: 'test',
        category: 'system',
        confidence: 0.8,
        targetOS: 'invalid_os',
        parameters: {},
        steps: [],
        voiceResponse: 'Test',
      });

      const result = parser.parse(rawResponse);
      expect(result.targetOS).toBe('auto');
    });
  });
});
