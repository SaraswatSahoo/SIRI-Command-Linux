import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 15000,
    // Tests must never touch the real desktop or the real Claude API.
    env: { JARVIS_TEST: '1' },
  },
});
