import { Router } from 'express';
import { h, or404, paramId, parseWith } from '../lib/http';
import { buildMinutes, createThread, deleteThread, getThread, getThreadDetails, listThreads, runAssistantTurn } from '../services/assistant';
import { assertLlmReady, testLlm } from '../services/llm';
import { getSettings } from '../services/settings';
import { chatSchema, llmTestSchema, minutesSchema, threadCreateSchema } from '../../shared/schemas';

const router = Router();
const KEEP_ALIVE_MS = 20_000;

/** Отправляет событие SSE, если соединение ещё открыто. */
function writeEvent(res: import('express').Response, event: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Вкладка уже закрыла соединение — сохранять ответ сервис всё равно продолжит
  }
}

/** Проверка соединения с LLM; незаполненные поля берутся из сохранённых настроек. */
router.post(
  '/llm/test',
  h(async (req, _res, ctx) => {
    const input = parseWith(llmTestSchema, req.body ?? {});
    await testLlm(ctx.db, input);
    return { ok: true };
  }),
);

// --- Потоки ассистента ---------------------------------------------------------

router.get(
  '/assistant/threads',
  h((_req, _res, ctx) => listThreads(ctx.db)),
);

router.post(
  '/assistant/threads',
  h((req, _res, ctx) => createThread(ctx.db, parseWith(threadCreateSchema, req.body ?? {}))),
);

/** Протокол встречи по заметкам пользователя. */
router.post(
  '/assistant/minutes',
  h(async (req, _res, ctx) => buildMinutes(ctx.db, parseWith(minutesSchema, req.body))),
);

router.get(
  '/assistant/threads/:id',
  h((req, _res, ctx) => or404(getThreadDetails(ctx.db, paramId(req)), 'Диалог не найден')),
);

router.delete(
  '/assistant/threads/:id',
  h((req, _res, ctx) => {
    or404(deleteThread(ctx.db, paramId(req)), 'Диалог не найден');
    return { ok: true };
  }),
);

/** Сообщение пользователя: ответ приходит потоком Server-Sent Events (delta, tool, done, error). */
router.post(
  '/assistant/threads/:id/messages',
  h(async (req, res, ctx) => {
    const threadId = paramId(req);
    const thread = or404(getThread(ctx.db, threadId), 'Диалог не найден');
    const { message } = parseWith(chatSchema, req.body);
    assertLlmReady(getSettings(ctx.db).llm);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write(': connected\n\n');

    const controller = new AbortController();
    let finished = false;
    const keepAlive = setInterval(() => {
      if (res.writableEnded || res.destroyed) return;
      try {
        res.write(': ping\n\n');
      } catch {
        // Соединение закрылось между проверкой и записью
      }
    }, KEEP_ALIVE_MS);
    const onClose = () => {
      if (!finished) controller.abort();
    };
    res.on('close', onClose);

    try {
      await runAssistantTurn(ctx, thread.id, message, {
        signal: controller.signal,
        onEvent: (event, data) => writeEvent(res, event, data),
      });
    } finally {
      finished = true;
      clearInterval(keepAlive);
      res.off('close', onClose);
      if (!res.writableEnded && !res.destroyed) res.end();
    }
  }),
);

export const assistantRouter = router;
