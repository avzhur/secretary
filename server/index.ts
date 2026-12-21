import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { migrate, openDatabase } from './db';
import type { AppContext } from './lib/context';
import { boundedInt } from './lib/http';
import { createLogger } from './lib/logger';
import { SseHub } from './lib/sse';
import { startJobs } from './jobs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const distDir = path.join(root, 'dist');
const host = '127.0.0.1';
const port = boundedInt(process.env.PORT, 3000, 1, 65535);
const dataDir = process.env.SECRETARY_DATA_DIR ?? path.join(root, 'data');

const log = createLogger(path.join(dataDir, 'logs'));
const db = openDatabase(path.join(dataDir, 'secretary.db'));
const schemaVersion = migrate(db);
const isDev = !existsSync(path.join(distDir, 'index.html'));
const ctx: AppContext = { db, root, dataDir, isDev, schemaVersion, sse: new SseHub(), log };

const app = createApp(ctx, { staticDir: distDir });
const server = app.listen(port, host, () => {
  log.info(`Секретарь запущен: http://${host}:${port} (схема базы v${schemaVersion})`);
  if (isDev) log.info('Собранный интерфейс не найден — отдан только API. Для разработки: npm run dev');
});
const stopJobs = startJobs(ctx);

let stopping = false;
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  log.info(`Остановка по сигналу ${signal}`);
  stopJobs();
  server.close(() => {
    try {
      db.close();
    } catch (err) {
      log.warn('База данных не закрылась аккуратно', err);
    }
    process.exit(0);
  });
  // Если соединения не закрылись за 5 секунд — выходим всё равно
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
