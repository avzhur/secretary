import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

type Level = 'info' | 'warn' | 'error';

function formatError(err: unknown): string {
  if (err instanceof Error) return `${err.message}${err.stack ? `\n${err.stack}` : ''}`;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export interface Logger {
  info: (msg: string) => void;
  warn: (msg: string, err?: unknown) => void;
  error: (msg: string, err?: unknown) => void;
}

/** Пишет в консоль и в ежедневный файл data/logs/app-ГГГГ-ММ-ДД.log. */
export function createLogger(logsDir: string | null): Logger {
  const write = (level: Level, msg: string, err?: unknown) => {
    const stamp = new Date().toISOString();
    const line = `[${stamp}] ${level.toUpperCase()} ${msg}${err !== undefined ? `\n  ${formatError(err)}` : ''}\n`;
    if (level === 'error') console.error(line.trimEnd());
    else if (level === 'warn') console.warn(line.trimEnd());
    else console.log(line.trimEnd());
    if (logsDir) {
      const day = stamp.slice(0, 10);
      void appendFile(path.join(logsDir, `app-${day}.log`), line).catch(() => {
        /* логирование не должно ронять приложение */
      });
    }
  };
  if (logsDir) void mkdir(logsDir, { recursive: true }).catch(() => undefined);
  return {
    info: (msg) => write('info', msg),
    warn: (msg, err) => write('warn', msg, err),
    error: (msg, err) => write('error', msg, err),
  };
}

export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
