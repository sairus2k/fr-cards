import pino from 'pino';

export const log = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  transport:
    process.stdout.isTTY && !process.env.NO_PRETTY
      ? { target: 'pino/file', options: { destination: 1 } }
      : undefined,
  base: undefined,
});
