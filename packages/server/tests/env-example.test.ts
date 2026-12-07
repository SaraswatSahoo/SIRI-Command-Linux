import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';
import { loadConfig, REPO_ROOT } from '../src/config.js';

describe('.env.example', () => {
  const example = parse(readFileSync(resolve(REPO_ROOT, '.env.example')));

  it('is valid once a key is filled in (blank optional values are fine)', () => {
    const c = loadConfig({ ...example, SIRI_API_KEY: 'a'.repeat(48), DB_PATH: ':memory:' });
    expect(c.USER_NAME).toBeFalsy();
    expect(c.HASS_URL).toBeFalsy();
    expect(c.NTFY_URL).toBeFalsy();
    expect(c.CLAUDE_EFFORT).toBe('medium');
    expect(c.HOST).toBe('0.0.0.0');
  });

  it('refuses to start with the blank key', () => {
    expect(() => loadConfig({ ...example, DB_PATH: ':memory:' })).toThrow(/SIRI_API_KEY/);
  });
});
