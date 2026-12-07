import pino from 'pino';

const isTest = process.env.JARVIS_TEST === '1';
const pretty = !isTest && process.stdout.isTTY;

export const logger = pino({
  level: isTest ? 'silent' : (process.env.LOG_LEVEL ?? 'info'),
  // Never log secrets, even if an object containing them is passed in.
  redact: {
    paths: ['*.password', '*.token', '*.apiKey', '*.authorization', 'password', 'token'],
    censor: '[redacted]',
  },
  ...(pretty
    ? { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } }
    : {}),
});

export const createLogger = (name: string) => logger.child({ name });
