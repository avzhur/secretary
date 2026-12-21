import { Router } from 'express';
import type { Request } from 'express';
import type { AppContext } from '../lib/context';
import { assistantRouter } from './assistant';
import { backupRouter } from './backup';
import { calendarRouter } from './calendar';
import { eventsRouter } from './events';
import { miscRouter } from './misc';
import { notesRouter } from './notes';
import { projectsRouter } from './projects';
import { secretaryRouter } from './secretary';
import { tasksRouter } from './tasks';

const KEEP_ALIVE_MS = 25_000;

/** Вкладка представляется заголовком X-Client-Id (изменения) или параметром client (поток событий). */
function clientIdOf(req: Request): string | null {
  const value = String(req.get('X-Client-Id') ?? req.query.client ?? '');
  return /^[\w-]{8,64}$/.test(value) ? value : null;
}

/** Все маршруты /api. Порядок важен: /events/stream объявляется раньше, чем /events/:id. */
export function createApiRouter(ctx: AppContext): Router {
  const api = Router();
  api.use((req, _res, next) => {
    req.ctx = ctx;
    // Сигнал об изменении не рассылается той вкладке, из которой оно пришло: она обновляет данные сама
    const clientId = clientIdOf(req);
    if (clientId) {
      req.ctx = {
        ...ctx,
        sse: {
          add: (res, id) => ctx.sse.add(res, id),
          broadcast: (event, data) => ctx.sse.broadcast(event, data),
          changed: (type) => ctx.sse.changed(type, clientId),
          get size() {
            return ctx.sse.size;
          },
        },
      };
    }
    next();
  });

  api.get('/health', (_req, res) => {
    res.json({ ok: true, schemaVersion: ctx.schemaVersion });
  });

  /** Поток Server-Sent Events: напоминания и сигнал «данные изменились» для всех вкладок. */
  api.get('/events/stream', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    const keepAlive = setInterval(() => res.write(': ping\n\n'), KEEP_ALIVE_MS);
    res.on('close', () => clearInterval(keepAlive));
    ctx.sse.add(res, clientIdOf(req));
  });

  api.use(tasksRouter);
  api.use(projectsRouter);
  api.use(eventsRouter);
  api.use(notesRouter);
  api.use(secretaryRouter);
  api.use(assistantRouter);
  api.use(calendarRouter);
  api.use(backupRouter);
  api.use(miscRouter);

  api.use((_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Маршрут не найден' } });
  });
  return api;
}
