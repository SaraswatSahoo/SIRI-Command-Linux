import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PromptBuilder } from '../../../src/ai/prompt-builder.js';
import type { PluginCapability } from '@siri-command/shared';

describe('PromptBuilder', () => {
  let builder: PromptBuilder;

  beforeEach(() => {
    builder = new PromptBuilder();
  });

  const mockCapabilities: PluginCapability[] = [
    {
      name: 'browser_navigate',
      description: 'Navigate to a website by URL or site name',
      keywords: ['open', 'go to', 'navigate', 'browse', 'visit'],
      parameters: [
        {
          name: 'url',
          type: 'string',
          description: 'URL or site name to navigate to',
          required: true,
        },
      ],
      examples: ['open YouTube', 'go to GitHub', 'navigate to google.com'],
    },
    {
      name: 'linux_volume_set',
      description: 'Set the system volume to a specific level',
      keywords: ['volume', 'sound', 'audio', 'set volume'],
      parameters: [
        {
          name: 'level',
          type: 'number',
          description: 'Volume level (0-100)',
          required: true,
        },
      ],
      examples: ['set volume to 50', 'volume 80 percent'],
    },
  ];

  describe('buildSystemPrompt', () => {
    it('should include all capabilities', () => {
      const prompt = builder.buildSystemPrompt({
        capabilities: mockCapabilities,
        os: 'linux',
        desktopEnvironment: 'hyprland',
      });

      expect(prompt).toContain('browser_navigate');
      expect(prompt).toContain('linux_volume_set');
      expect(prompt).toContain('Navigate to a website');
    });

    it('should include OS information', () => {
      const prompt = builder.buildSystemPrompt({
        capabilities: [],
        os: 'linux',
        desktopEnvironment: 'hyprland',
        displayServer: 'wayland',
      });

      expect(prompt).toContain('linux');
      expect(prompt).toContain('hyprland');
      expect(prompt).toContain('wayland');
    });

    it('should include recent commands when provided', () => {
      const prompt = builder.buildSystemPrompt({
        capabilities: [],
        os: 'linux',
        desktopEnvironment: 'hyprland',
        recentCommands: ['open YouTube', 'increase volume'],
      });

      expect(prompt).toContain('open YouTube');
      expect(prompt).toContain('increase volume');
    });

    it('should include workflows when provided', () => {
      const prompt = builder.buildSystemPrompt({
        capabilities: [],
        os: 'linux',
        desktopEnvironment: 'hyprland',
        workflows: [
          { name: 'coding_mode', triggers: ["I'm going to code", 'start coding'] },
        ],
      });

      expect(prompt).toContain('coding_mode');
      expect(prompt).toContain("I'm going to code");
    });

    it('should include JSON output schema', () => {
      const prompt = builder.buildSystemPrompt({
        capabilities: [],
        os: 'linux',
        desktopEnvironment: 'hyprland',
      });

      expect(prompt).toContain('"intent"');
      expect(prompt).toContain('"confidence"');
      expect(prompt).toContain('"voiceResponse"');
      expect(prompt).toContain('"steps"');
    });
  });

  describe('buildUserPrompt', () => {
    it('should wrap command in user prompt', () => {
      const prompt = builder.buildUserPrompt('open YouTube');
      expect(prompt).toContain('open YouTube');
    });
  });
});
