# SIRI Command — Plugin Development Guide

## Overview

SIRI Command uses a modular plugin architecture. Each plugin is an independent module that registers capabilities, handles actions, and can be enabled/disabled at runtime.

## Plugin Interface

Every plugin must implement the `IPlugin` interface:

```typescript
import type {
  PluginMetadata,
  PluginCapability,
  PluginHealthStatus,
  ExecutionResult,
} from '@siri-command/shared';

export interface IPlugin {
  readonly metadata: PluginMetadata;
  readonly capabilities: PluginCapability[];

  initialize(context: PluginContext): Promise<void>;
  execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult>;
  healthCheck(): Promise<PluginHealthStatus>;
  shutdown(): Promise<void>;
}
```

## Creating a Plugin

### Step 1: Create Plugin Directory

```
packages/server/src/plugins/my-plugin/
├── index.ts          # Main plugin file
├── my-feature.ts     # Feature implementation
└── another.ts        # Another feature
```

### Step 2: Implement the Plugin

```typescript
// packages/server/src/plugins/my-plugin/index.ts

import type {
  PluginMetadata,
  PluginCapability,
  PluginHealthStatus,
  ExecutionResult,
} from '@siri-command/shared';
import type { IPlugin, PluginContext } from '../../core/interfaces/plugin.js';

export class MyPlugin implements IPlugin {
  readonly metadata: PluginMetadata = {
    id: 'my-plugin',
    name: 'My Custom Plugin',
    version: '1.0.0',
    description: 'Does something awesome',
    author: 'Your Name',
    supportedOS: ['linux', 'windows'],
    category: 'custom',
  };

  readonly capabilities: PluginCapability[] = [
    {
      name: 'my_action',
      description: 'Performs my custom action',
      keywords: ['do', 'my', 'thing', 'custom'],
      parameters: [
        {
          name: 'target',
          type: 'string',
          description: 'What to act on',
          required: true,
        },
      ],
      examples: [
        'do my thing on the project',
        'run custom action for deploy',
      ],
    },
  ];

  private context!: PluginContext;

  async initialize(context: PluginContext): Promise<void> {
    this.context = context;
    this.context.logger.info('MyPlugin initialized');
  }

  async execute(
    action: string,
    params: Record<string, unknown>,
  ): Promise<ExecutionResult> {
    switch (action) {
      case 'my_action':
        return this.doMyAction(params.target as string);
      default:
        return {
          success: false,
          error: `Unknown action: ${action}`,
          logs: [],
          voiceResponse: `I don't know how to ${action}`,
        };
    }
  }

  private async doMyAction(target: string): Promise<ExecutionResult> {
    try {
      const result = await this.context.shell.executeBinary(
        'echo',
        ['Doing thing on', target],
      );

      return {
        success: true,
        data: { output: result.stdout },
        logs: [`Executed action on ${target}`],
        voiceResponse: `Done with ${target}`,
      };
    } catch (error) {
      return {
        success: false,
        error: String(error),
        logs: [`Failed to execute on ${target}`],
        voiceResponse: `Failed to process ${target}`,
      };
    }
  }

  async healthCheck(): Promise<PluginHealthStatus> {
    return {
      pluginId: this.metadata.id,
      healthy: true,
      message: 'Plugin is operational',
      lastChecked: new Date().toISOString(),
    };
  }

  async shutdown(): Promise<void> {
    this.context.logger.info('MyPlugin shutting down');
  }
}
```

### Step 3: Register the Plugin

Add your plugin to the plugin initialization in `packages/server/src/index.ts`:

```typescript
import { MyPlugin } from './plugins/my-plugin/index.js';

// In the initialization:
pluginManager.register(new MyPlugin());
```

## Plugin Context

The `PluginContext` provides these utilities:

```typescript
interface PluginContext {
  logger: pino.Logger;      // Structured logger
  shell: SafeShellExecutor; // Safe command execution
  config: AppConfig;        // Application configuration
  platform: PlatformInfo;   // OS/DE detection
}
```

### Using the Shell Executor

**Always use `executeBinary` with argument arrays** (never string concatenation):

```typescript
// ✅ SAFE - arguments passed as array
const result = await this.context.shell.executeBinary(
  'git', ['clone', repoUrl, targetDir]
);

// ❌ UNSAFE - never do this
const result = await this.context.shell.executeScript(
  `git clone ${repoUrl}` // Injection risk!
);
```

### Checking Platform

```typescript
if (this.context.platform.os === 'linux') {
  if (this.context.platform.desktopEnvironment === 'hyprland') {
    // Use hyprctl
  }
}
```

## Capability Schema

Capabilities tell the AI what your plugin can do:

```typescript
{
  name: 'unique_action_name',     // Used in execute() routing
  description: 'Clear description for the AI to understand',
  keywords: ['words', 'that', 'trigger', 'this'],
  parameters: [
    {
      name: 'param_name',
      type: 'string',              // string | number | boolean | array | object
      description: 'What this parameter does',
      required: true,
      default: 'optional default',
      enum: ['option1', 'option2'], // Optional: restrict values
    },
  ],
  examples: [
    'Natural language examples that should trigger this action',
    'Another example command',
  ],
}
```

## Best Practices

1. **Return meaningful voice responses** — The `voiceResponse` field is spoken by Siri
2. **Log extensively** — Use `this.context.logger` for debugging
3. **Handle errors gracefully** — Never throw uncaught exceptions
4. **Keep capabilities focused** — One capability per logical action
5. **Write descriptive capability names** — The AI uses descriptions to match commands
6. **Include example phrases** — Helps the AI understand intent
7. **Check OS compatibility** — Use `supportedOS` to limit where your plugin runs
8. **Clean up resources** — Implement `shutdown()` properly
9. **Health checks matter** — Return accurate health status

## Testing Plugins

```typescript
// tests/unit/plugins/my-plugin.test.ts
import { describe, it, expect, vi } from 'vitest';
import { MyPlugin } from '../../../src/plugins/my-plugin/index.js';

describe('MyPlugin', () => {
  const mockContext = {
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    shell: {
      executeBinary: vi.fn().mockResolvedValue({ stdout: 'ok', stderr: '', exitCode: 0 }),
    },
    config: {},
    platform: { os: 'linux', desktopEnvironment: 'hyprland' },
  };

  it('should execute my_action', async () => {
    const plugin = new MyPlugin();
    await plugin.initialize(mockContext as any);

    const result = await plugin.execute('my_action', { target: 'test' });
    expect(result.success).toBe(true);
    expect(result.voiceResponse).toContain('test');
  });
});
```
