import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, type TestApp } from './helpers';

let app: TestApp;

/** Читает поток в фоне; next() ждёт следующую порцию данных не дольше timeout мс (null — данных не было). */
function pump(reader: ReadableStreamDefaultReader<Uint8Array>): { next: (timeoutMs: number) => Promise<string | null> } {
  const chunks: string[] = [];
  let cursor = 0;
  const waiting: { wake: (() => void) | null } = { wake: null };
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(new TextDecoder().decode(value));
        waiting.wake?.();
        waiting.wake = null;
      }
    } catch {
      // Поток закрыт
    }
    waiting.wake?.();
  })();
  return {
    next: async (timeoutMs) => {
      if (chunks.length <= cursor) {
        await new Promise<void>((resolve) => {
          waiting.wake = resolve;
          setTimeout(resolve, timeoutMs);
        });
      }
      return chunks.length > cursor ? chunks[cursor++] : null;
    },
  };
}

beforeEach(() => {
  app = createTestApp();
});

afterEach(() => {
  app.close();
});

describe('доступ к серверу', () => {
  it('проверка работоспособности', async () => {
    const res = await app.request.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, schemaVersion: 2 });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('запрос с чужим заголовком Host отбивается', async () => {
    const res = await app.request.get('/api/health').set('Host', 'evil.example');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('локальные адреса в Host проходят', async () => {
    for (const host of ['localhost:3000', '127.0.0.1:5173', '[::1]:3000']) {
      expect((await app.request.get('/api/health').set('Host', host)).status).toBe(200);
    }
  });

  it('API принимает только JSON', async () => {
    const text = await app.request.post('/api/tasks').set('Content-Type', 'text/plain').send('title=Купить хлеб');
    expect(text.status).toBe(415);
    expect(text.body.error.code).toBe('unsupported_media_type');
    // Отправка формы с чужой страницы
    const form = await app.request.post('/api/tasks').type('form').send({ title: 'x' });
    expect(form.status).toBe(415);
    const multipart = await app.request.post('/api/tasks').field('title', 'x');
    expect(multipart.status).toBe(415);
    // Ничего не создано
    expect((await app.request.get('/api/tasks')).body).toEqual([]);
  });

  it('некорректный JSON даёт 400', async () => {
    const res = await app.request
      .post('/api/tasks')
      .set('Content-Type', 'application/json')
      .send('{"title": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('error');
  });

  it('неизвестный маршрут отвечает JSON-ошибкой', async () => {
    const res = await app.request.get('/api/no-such-route');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });
});

describe('ошибки', () => {
  it('ошибка валидации — 400 с понятным сообщением', async () => {
    const res = await app.request.post('/api/tasks').send({ dueDate: 'завтра' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation');
    expect(res.body.error.message).toBe('title: Укажите название; dueDate: Некорректная дата (ожидается ГГГГ-ММ-ДД)');
  });

  it('сообщения об ошибках — на русском', async () => {
    const res = await app.request.post('/api/tasks').send({ title: 'x', estimateMinutes: 'много' });
    expect(res.body.error.message).toContain('estimateMinutes: Неверный ввод');
    const empty = await app.request.post('/api/tasks').send({ title: '   ' });
    expect(empty.body.error.message).toBe('title: Укажите название');
  });

  it('некорректные даты в параметрах отбиваются', async () => {
    const res = await app.request.get('/api/tasks').query({ from: '20.03.2026', to: '2026-03-30' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('from');
  });

  it('несуществующий объект — 404 с фразой в правильном роде', async () => {
    const task = await app.request.get('/api/tasks/nope');
    expect(task.status).toBe(404);
    expect(task.body.error).toEqual({ code: 'not_found', message: 'Задача не найдена' });
    expect((await app.request.get('/api/projects/nope')).body.error.message).toBe('Проект не найден');
    expect((await app.request.get('/api/events/nope')).body.error.message).toBe('Событие не найдено');
  });
});

describe('поток событий', () => {
  it('отдаёт подключившимся вкладкам сигнал об изменениях', async () => {
    const server = app.app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    const controller = new AbortController();
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/events/stream`, { signal: controller.signal });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      expect(app.ctx.sse.size).toBe(1);

      const reader = response.body!.getReader();
      const decode = async (): Promise<string> => new TextDecoder().decode((await reader.read()).value);
      expect(await decode()).toContain('connected');

      await app.request.post('/api/tasks').send({ title: 'Задача' });
      const event = await decode();
      expect(event).toContain('event: change');
      expect(event).toContain('"type":"task"');
    } finally {
      controller.abort();
    }
    // Отключение клиента приходит асинхронным событием close
    await vi.waitFor(() => expect(app.ctx.sse.size).toBe(0));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('вкладка, из которой пришло изменение, не получает лишний сигнал', async () => {
    const server = app.app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    const origin = new AbortController();
    const other = new AbortController();
    const TAB = 'tab-11111111';
    try {
      const open = (query: string, signal: AbortSignal) =>
        fetch(`http://127.0.0.1:${port}/api/events/stream${query}`, { signal });
      const own = pump((await open(`?client=${TAB}`, origin.signal)).body!.getReader());
      const alien = pump((await open('', other.signal)).body!.getReader());
      expect(app.ctx.sse.size).toBe(2);
      expect(await own.next(2000)).toContain('connected');
      expect(await alien.next(2000)).toContain('connected');

      // Изменение из своей вкладки: остальные получают сигнал, своя — нет
      await app.request.post('/api/tasks').set('X-Client-Id', TAB).send({ title: 'Задача' });
      expect(await alien.next(2000)).toContain('"type":"task"');
      expect(await own.next(300)).toBeNull();

      // Изменение из другой вкладки доходит
      await app.request.post('/api/tasks').set('X-Client-Id', 'tab-22222222').send({ title: 'Ещё задача' });
      expect(await own.next(2000)).toContain('"type":"task"');
    } finally {
      origin.abort();
      other.abort();
    }
    await vi.waitFor(() => expect(app.ctx.sse.size).toBe(0));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
