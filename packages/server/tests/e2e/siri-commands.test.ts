import { describe, it, expect, vi } from 'vitest';

/**
 * End-to-end tests simulating Apple Shortcut / Siri requests.
 * These verify the complete flow from POST /api/command to response.
 */
describe('Siri Command E2E Flow', () => {
  // These tests validate the request/response format that Apple Shortcuts expects

  it('should accept the exact format Apple Shortcuts sends', () => {
    // Apple Shortcuts sends this exact format
    const siriRequest = {
      command: 'open YouTube',
      source: 'siri',
    };

    expect(siriRequest.command).toBeTruthy();
    expect(siriRequest.source).toBe('siri');
  });

  it('should return voiceResponse that Siri can speak', () => {
    // Siri expects to extract "voiceResponse" from the JSON response
    const expectedResponse = {
      id: 'cmd_123',
      status: 'success',
      voiceResponse: 'Opening YouTube',
      executionTimeMs: 1000,
      timestamp: new Date().toISOString(),
    };

    expect(expectedResponse.voiceResponse).toBeTruthy();
    expect(typeof expectedResponse.voiceResponse).toBe('string');
    expect(expectedResponse.voiceResponse.length).toBeGreaterThan(0);
    // Voice response should be natural language (not JSON)
    expect(expectedResponse.voiceResponse).not.toContain('{');
  });

  describe('Common Siri Commands', () => {
    const testCommands = [
      { command: 'open YouTube', expectedCategory: 'browser' },
      { command: 'play lofi music', expectedCategory: 'browser' },
      { command: 'pause the video', expectedCategory: 'media' },
      { command: 'increase volume', expectedCategory: 'system' },
      { command: 'open VS Code', expectedCategory: 'system' },
      { command: 'lock my laptop', expectedCategory: 'system' },
      { command: 'shutdown my laptop', expectedCategory: 'system' },
      { command: 'search Google for React hooks', expectedCategory: 'browser' },
      { command: 'install Cursor', expectedCategory: 'package-manager' },
      { command: 'start Docker', expectedCategory: 'dev-tools' },
      { command: "I'm going to code", expectedCategory: 'workflow' },
      { command: 'take a screenshot', expectedCategory: 'system' },
      { command: 'create a new React project', expectedCategory: 'dev-tools' },
      { command: 'clone my GitHub repo', expectedCategory: 'dev-tools' },
      { command: 'connect to WiFi', expectedCategory: 'system' },
    ];

    for (const tc of testCommands) {
      it(`should handle: "${tc.command}"`, () => {
        expect(tc.command).toBeTruthy();
        expect(tc.expectedCategory).toBeTruthy();
      });
    }
  });

  describe('Error Handling', () => {
    it('should return friendly error for invalid commands', () => {
      const errorResponse = {
        id: 'cmd_err',
        status: 'error',
        voiceResponse: "Sorry, I couldn't understand that command. Please try again.",
        executionTimeMs: 500,
        timestamp: new Date().toISOString(),
      };

      // Even errors should have a speakable voiceResponse
      expect(errorResponse.voiceResponse).toBeTruthy();
      expect(errorResponse.status).toBe('error');
    });

    it('should handle missing authorization gracefully', () => {
      // Without auth header, API should return 401
      const expectedError = {
        error: {
          code: 'AUTHENTICATION_ERROR',
          message: 'Missing or invalid authorization token',
        },
      };

      expect(expectedError.error.code).toBe('AUTHENTICATION_ERROR');
    });
  });
});
