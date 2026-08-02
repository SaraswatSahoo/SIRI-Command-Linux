import { z } from 'zod';
import dotenv from 'dotenv';
import { resolve } from 'path';

// Load .env from project root
dotenv.config({ path: resolve(process.cwd(), '.env') });
dotenv.config({ path: resolve(process.cwd(), '..', '..', '.env') });

/**
 * Validated environment configuration schema.
 * All environment variables are validated and typed at startup.
 */
const envSchema = z.object({
  // Server
  SERVER_PORT: z.string().default('3000').transform(Number),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),

  // Authentication
  SIRI_API_KEY: z.string().min(1, 'SIRI_API_KEY is required'),

  // AI Provider
  AI_PROVIDER: z.enum(['gemini', 'openai', 'ollama']).default('gemini'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-1.5-flash'),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  OLLAMA_HOST: z.string().default('http://localhost:11434'),
  OLLAMA_MODEL: z.string().default('llama3.2'),

  // Target OS
  DEFAULT_TARGET_OS: z.enum(['auto', 'windows', 'linux']).default('auto'),

  // Browser
  BROWSER_PREFERENCE: z.enum(['chrome', 'brave']).default('chrome'),
  BROWSER_DEBUG_PORT: z.string().default('9222').transform(Number),
  CHROME_PROFILE: z.string().default('Profile 5'),

  // Database
  DB_PATH: z.string().default('./data/siri-command.db'),

  // Security
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  RATE_LIMIT_WINDOW_MS: z.string().default('60000').transform(Number),
  RATE_LIMIT_MAX: z.string().default('60').transform(Number),

  // Tailscale
  TAILSCALE_ENABLED: z.string().default('false').transform((v) => v === 'true'),

  // Home Assistant
  HASS_URL: z.string().optional(),
  HASS_TOKEN: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema>;

let _config: AppConfig | null = null;

/**
 * Parse and validate environment variables.
 * Throws on invalid configuration with descriptive error messages.
 */
export function loadConfig(): AppConfig {
  if (_config) return _config;

  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.issues.map(
      (issue) => `  ${issue.path.join('.')}: ${issue.message}`,
    );
    console.error('❌ Invalid environment configuration:\n' + errors.join('\n'));
    console.error('\nCopy .env.example to .env and fill in required values.');
    process.exit(1);
  }

  _config = result.data;

  // Validate AI provider has required keys
  if (_config.AI_PROVIDER === 'gemini' && !_config.GEMINI_API_KEY) {
    console.error('❌ GEMINI_API_KEY is required when AI_PROVIDER=gemini');
    process.exit(1);
  }
  if (_config.AI_PROVIDER === 'openai' && !_config.OPENAI_API_KEY) {
    console.error('❌ OPENAI_API_KEY is required when AI_PROVIDER=openai');
    process.exit(1);
  }

  return _config;
}

/** Get the current config (must call loadConfig first) */
export function getConfig(): AppConfig {
  if (!_config) return loadConfig();
  return _config;
}

// For backwards compat
export const env = loadConfig();
