import type { DatabaseSync } from 'node:sqlite';
import type { Logger } from './logger';
import type { SseHub } from './sse';

/** Часть SseHub, доступная маршруту: для запроса от конкретной вкладки сигнал об изменении уходит только остальным. */
export type SsePort = Pick<SseHub, 'add' | 'broadcast' | 'changed' | 'size'>;

export interface AppContext {
  db: DatabaseSync;
  /** Корень проекта */
  root: string;
  dataDir: string;
  isDev: boolean;
  /** Версия схемы базы после миграций */
  schemaVersion: number;
  sse: SsePort;
  log: Logger;
}

declare module 'express-serve-static-core' {
  interface Request {
    ctx: AppContext;
  }
}
