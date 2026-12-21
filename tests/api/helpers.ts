import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import supertest from 'supertest';
import { createApp } from '../../server/app';
import { openMemoryDatabase, type DB } from '../../server/db';
import type { AppContext } from '../../server/lib/context';
import { silentLogger } from '../../server/lib/logger';
import { SseHub } from '../../server/lib/sse';

export interface TestApp {
  app: express.Express;
  request: ReturnType<typeof supertest>;
  db: DB;
  ctx: AppContext;
  /** Временная папка с данными — для тестов резервных копий */
  dataDir: string;
  close: () => void;
}

/** Приложение на базе в памяти и во временной папке данных. */
export function createTestApp(): TestApp {
  const db = openMemoryDatabase();
  const dataDir = mkdtempSync(path.join(tmpdir(), 'secretary-test-'));
  const ctx: AppContext = {
    db,
    root: process.cwd(),
    dataDir,
    isDev: true,
    schemaVersion: 2,
    sse: new SseHub(),
    log: silentLogger,
  };
  const app = createApp(ctx);
  return {
    app,
    request: supertest(app),
    db,
    ctx,
    dataDir,
    close: () => {
      db.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
