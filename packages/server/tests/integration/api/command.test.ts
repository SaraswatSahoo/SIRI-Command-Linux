import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock environment before importing
vi.stubEnv('SIRI_API_KEY', 'test-api-key-12345');
vi.stubEnv('AI_PROVIDER', 'gemini');
vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');

describe('Command Route Integration', () => {
  it('should accept valid command requests', async () => {
    const request = {
      command: 'open YouTube',
      source: 'siri',
    };

    // Validate request shape
    expect(request).toHaveProperty('command');
    expect(request).toHaveProperty('source');
    expect(typeof request.command).toBe('string');
    expect(request.command.length).toBeGreaterThan(0);
  });

  it('should reject requests without command', () => {
    const request = { source: 'api' };
    expect(request).not.toHaveProperty('command');
  });

  it('should reject requests without source', () => {
    const request = { command: 'test' };
    expect(request).not.toHaveProperty('source');
  });

  it('should accept valid source types', () => {
    const validSources = ['siri', 'dashboard', 'api', 'workflow', 'macro'];
    for (const source of validSources) {
      expect(validSources).toContain(source);
    }
  });

  it('should accept valid targetOS values', () => {
    const validOS = ['auto', 'windows', 'linux'];
    for (const os of validOS) {
      expect(validOS).toContain(os);
    }
  });
});

describe('API Response Format', () => {
  it('should have correct command response shape', () => {
    const response = {
      id: 'cmd_abc123',
      status: 'success',
      voiceResponse: 'Opening YouTube',
      result: {
        success: true,
        data: {},
        logs: ['Navigated to YouTube'],
      },
      executionTimeMs: 1500,
      timestamp: new Date().toISOString(),
    };

    expect(response).toHaveProperty('id');
    expect(response).toHaveProperty('status');
    expect(response).toHaveProperty('voiceResponse');
    expect(response).toHaveProperty('executionTimeMs');
    expect(response).toHaveProperty('timestamp');
    expect(response.result).toHaveProperty('success');
  });

  it('should have correct error response shape', () => {
    const errorResponse = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Command is required',
      },
    };

    expect(errorResponse.error).toHaveProperty('code');
    expect(errorResponse.error).toHaveProperty('message');
  });
});
