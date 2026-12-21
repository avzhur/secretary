import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import type { AppContext } from './lib/context';
import { errorHandler } from './lib/http';
import { createApiRouter } from './routes';

export interface AppOptions {
  /** Раздавать собранный интерфейс из этой папки, если в ней есть index.html. */
  staticDir?: string;
}

// Проверка Host закрывает доступ через DNS rebinding: чужой сайт не сможет обращаться к API по своему имени.
const ALLOWED_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const jsonError = (res: express.Response, status: number, code: string, message: string): void => {
  res.status(status).json({ error: { code, message } });
};

/** Собирает Express-приложение: защита доступа, API и, если есть сборка, статический интерфейс. */
export function createApp(ctx: AppContext, options: AppOptions = {}): Express {
  const app = express();
  app.disable('x-powered-by');

  // --- Доступ только с этого компьютера --------------------------------------
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const host = req.headers.host;
    if (!host || !ALLOWED_HOST.test(host)) {
      jsonError(res, 403, 'forbidden', 'Приложение доступно только с этого компьютера');
      return;
    }
    next();
  });

  // --- API принимает только JSON ----------------------------------------------
  // Формы и «простые» запросы с чужого сайта имеют другой тип содержимого и отбиваются здесь.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      next();
      return;
    }
    const type = req.headers['content-type'];
    if (type && !/^application\/json\b/i.test(type) && !/^text\/calendar\b/i.test(type)) {
      jsonError(res, 415, 'unsupported_media_type', 'API принимает только JSON');
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter(ctx));

  // --- Собранный интерфейс ----------------------------------------------------
  const staticDir = options.staticDir;
  const indexHtml = staticDir ? path.join(staticDir, 'index.html') : null;
  if (staticDir && indexHtml && existsSync(indexHtml)) {
    // Файлы с хэшем в имени кэшируются долго, остальное — на час
    app.use('/assets', express.static(path.join(staticDir, 'assets'), { immutable: true, maxAge: '365d', index: false }));
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    // Одностраничное приложение: любой адрес, кроме API и файлов, открывает index.html
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || path.extname(req.path) !== '') {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  }

  app.use(errorHandler(ctx.log));
  return app;
}
