import { z } from 'zod';
import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import { dirname, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root (works from src/ under tsx and from dist/ after build). */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const boolString = z
  .enum(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off'])
  .transform((v) => ['true', '1', 'yes', 'on'].includes(v));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),

  HOST: z.string().default('0.0.0.0'),
  SERVER_PORT: z.coerce.number().int().min(1).max(65535).default(7341),

  SIRI_API_KEY: z
    .string({ error: 'SIRI_API_KEY is required. Run `pnpm setup` or `openssl rand -hex 32`.' })
    .min(24, 'SIRI_API_KEY must be at least 24 characters (use `openssl rand -hex 32`).')
    .refine((v) => !/your-|change-?me|example/i.test(v), 'SIRI_API_KEY is still the placeholder value.'),

  ASSISTANT_NAME: z.string().min(1).default('JARVIS'),
  USER_NAME: z.string().default(''),

  CLAUDE_MODEL: z.string().min(1).default('claude-opus-5-5'),
  CLAUDE_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  CLAUDE_FALLBACKS: boolString.default(true),
  CLAUDE_WEB_SEARCH: boolString.default(true),
  /**
   * Which brain to use. api = Anthropic API (API key / `ant auth login`, pay per use).
   * claude-code = the local Claude Code CLI, i.e. your Claude subscription.
   * auto = api if an API key is set, otherwise Claude Code if it is installed.
   */
  CLAUDE_BACKEND: z.enum(['auto', 'api', 'claude-code']).default('auto'),
  /** Path to the `claude` binary (default: found on PATH or in ~/.local/bin). */
  CLAUDE_CODE_PATH: z.string().default(''),
  /**
   * Model for the Claude Code backend (alias like sonnet/opus or a full name). Defaults to sonnet:
   * included in Claude plans and quick enough for voice. Blank = your Claude Code default model
   * (which may need extra usage credits on some plans).
   */
  CLAUDE_CODE_MODEL: z.string().default('sonnet'),
  /** offline = quick rules only when Claude is unreachable; always = try quick rules first. */
  QUICK_COMMANDS: z.enum(['offline', 'always', 'never']).default('offline'),

  /**
   * When JARVIS asks before acting.
   * minimal  = only things that are hard to undo: shutdown/reboot/logout/hibernate, uninstalling,
   *            overwriting a file, smart-home locks/alarms, and shell commands that delete, kill or
   *            change the system (default).
   * standard = also installs, updates, every shell command, stopping services, Wi-Fi off, etc.
   * off      = never ask.
   */
  CONFIRM_LEVEL: z.enum(['minimal', 'standard', 'off']).default('minimal'),

  /** terminal = commands JARVIS runs open in a new terminal window you can watch; background = hidden. */
  COMMAND_WINDOW: z.enum(['terminal', 'background']).default('terminal'),
  /** Terminal for that window (kitty, alacritty, foot, ghostty, wezterm, konsole, gnome-terminal, xterm). Blank = $TERMINAL or the first installed. */
  TERMINAL_APP: z.string().default(''),

  SESSION_IDLE_MINUTES: z.coerce.number().min(1).max(24 * 60).default(30),
  CONFIRM_TIMEOUT_SECONDS: z.coerce.number().min(10).max(3600).default(120),

  DB_PATH: z.string().default('data/jarvis.db'),

  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(60),

  /** Optional push notifications to your phone via ntfy.sh (or self-hosted ntfy). */
  NTFY_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),

  HASS_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  HASS_TOKEN: z.string().optional(),

  BATTERY_ALERTS: boolString.default(true),
  /** Warn when the disk passes 85% / 95% full. */
  DISK_ALERTS: boolString.default(true),
  /** Tell you when a systemd service (system or user) fails. */
  SERVICE_ALERTS: boolString.default(true),
  /** Tell you when a Docker container crashes. */
  DOCKER_ALERTS: boolString.default(true),
  /** Run scheduled briefings (morning briefing, evening recap, your own schedules). */
  SCHEDULES: boolString.default(true),
  /** Suggest a break after this many minutes at the laptop without a pause (0 = off). */
  BREAK_REMINDER_MINUTES: z.coerce.number().int().min(0).max(600).default(0),
  /** Keep a private local log of which app/site/project is focused (for "what did I work on?"). Kept 30 days. */
  ACTIVITY_JOURNAL: boolString.default(true),
  /** Where files shared from the phone are saved (default ~/Downloads/From iPhone). */
  SHARE_DIR: z.string().default(''),
  /** Where background research reports go (default ~/Documents/JARVIS/Research). */
  RESEARCH_DIR: z.string().default(''),
  /** Where lecture/meeting recordings and notes go (default ~/Documents/JARVIS/Recordings). */
  NOTES_DIR: z.string().default(''),
});

export type AppConfig = z.infer<typeof schema>;

export class ConfigError extends Error {}

let cached: AppConfig | null = null;

/** Loads `.env` from the repository root and validates it. Throws ConfigError with readable messages. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, envFile = resolve(REPO_ROOT, '.env')): AppConfig {
  if (cached && env === process.env) return cached;
  if (env === process.env && existsSync(envFile)) {
    dotenv.config({ path: envFile, quiet: true });
  }
  const result = schema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.') || 'config'}: ${i.message}`);
    throw new ConfigError(`Invalid configuration in .env:\n${lines.join('\n')}`);
  }
  const config = result.data;
  if (config.DB_PATH !== ':memory:' && !isAbsolute(config.DB_PATH)) config.DB_PATH = resolve(REPO_ROOT, config.DB_PATH);
  if (config.HASS_URL && !config.HASS_TOKEN) {
    throw new ConfigError('Invalid configuration in .env:\n  - HASS_TOKEN is required when HASS_URL is set.');
  }
  if (env === process.env) cached = config;
  return config;
}

/** For tests: a valid config without touching process.env. */
export function testConfig(overrides: Partial<Record<keyof AppConfig, string>> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    SIRI_API_KEY: 'test-key-0123456789abcdef0123456789',
    DB_PATH: ':memory:',
    BATTERY_ALERTS: 'false',
    DISK_ALERTS: 'false',
    SERVICE_ALERTS: 'false',
    DOCKER_ALERTS: 'false',
    SCHEDULES: 'false',
    ACTIVITY_JOURNAL: 'false',
    CONFIRM_LEVEL: 'standard',
    ...overrides,
  } as NodeJS.ProcessEnv);
}
