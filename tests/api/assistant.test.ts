import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantMessage, AssistantThread, AssistantThreadDetails, Task } from '../../shared/types';
import { createTestApp, type TestApp } from './helpers';

let app: TestApp;
let llmHandler: ((url: string, init?: RequestInit) => Promise<Response>) | null = null;
const realFetch = globalThis.fetch;

beforeEach(() => {
  app = createTestApp();
  llmHandler = null;
  vi.stubGlobal('fetch', ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('http://llm.test/')) {
      if (!llmHandler) return Promise.reject(new TypeError('LLM не должен вызываться в этом тесте'));
      return llmHandler(url, init);
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  app.close();
});

async function enableLlm(llm: Record<string, unknown> = {}): Promise<void> {
  const res = await app.request.patch('/api/settings').send({
    llm: { provider: 'custom', baseUrl: 'http://llm.test/v1', model: 'test-model', apiKey: 'sk-test', ...llm },
  });
  expect(res.status).toBe(200);
}

function completion(content: string): Response {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-test',
      object: 'chat.completion',
      created: 1,
      model: 'test-model',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function errorResponse(status: number, message: string): Response {
  return new Response(
    JSON.stringify({ error: { message, type: 'invalid_request_error', param: null, code: null } }),
    { status, headers: { 'content-type': 'application/json' } },
  );
}

function chunk(delta: Record<string, unknown>, finish: string | null = null): string {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'test-model',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
}

function streamResponse(parts: ReadonlyArray<string>, init?: RequestInit, hold = false): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      if (!hold) {
        controller.close();
        return;
      }
      const signal = init?.signal;
      const fail = () => {
        try {
          controller.error(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        } catch {
          // Поток уже закрыт
        }
      };
      if (signal?.aborted) {
        fail();
        return;
      }
      signal?.addEventListener('abort', fail);
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function withServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  const server = app.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function readAll(response: Response): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  return text;
}

function parseEvents(text: string): Array<{ event: string; data: unknown }> {
  const events: Array<{ event: string; data: unknown }> = [];
  for (const block of text.split('\n\n')) {
    let event = '';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (event !== '' && data.length > 0) events.push({ event, data: JSON.parse(data.join('\n')) as unknown });
  }
  return events;
}

async function createThread(title?: string): Promise<AssistantThread> {
  const res = await app.request.post('/api/assistant/threads').send(title ? { title } : {});
  expect(res.status).toBe(200);
  return res.body as AssistantThread;
}

describe('/api/llm/test', () => {
  it('без модели и ключа отвечает 400 с подсказкой', async () => {
    const res = await app.request.post('/api/llm/test').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'llm_not_configured', message: 'Укажите модель ассистента в настройках' });

    const noKey = await app.request.post('/api/llm/test').send({ model: 'gpt-4o-mini' });
    expect(noKey.status).toBe(400);
    expect(noKey.body.error.message).toBe('Укажите ключ API ассистента в настройках');

    const badUrl = await app.request.post('/api/llm/test').send({ baseUrl: 'ftp://example.com' });
    expect(badUrl.status).toBe(400);
    expect(badUrl.body.error.message).toContain('Адрес должен начинаться с http:// или https://');
  });

  it('проверяет сохранённые настройки и переопределения из формы', async () => {
    await enableLlm({ model: 'saved-model' });
    const requests: Array<{ url: string; model: string; authorization: string | null }> = [];
    llmHandler = async (url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { model: string };
      const headers = new Headers(init?.headers);
      requests.push({ url, model: body.model, authorization: headers.get('authorization') });
      return completion('ок');
    };

    const saved = await app.request.post('/api/llm/test').send({});
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ ok: true });
    expect(requests[0]).toEqual({
      url: 'http://llm.test/v1/chat/completions',
      model: 'saved-model',
      authorization: 'Bearer sk-test',
    });

    const overridden = await app.request.post('/api/llm/test').send({ model: 'override-model', baseUrl: 'http://llm.test/v2' });
    expect(overridden.status).toBe(200);
    expect(requests[1]).toMatchObject({ url: 'http://llm.test/v2/chat/completions', model: 'override-model' });
  });

  it('ошибку ключа возвращает как 502 с понятным текстом', async () => {
    await enableLlm();
    llmHandler = async () => errorResponse(401, 'Incorrect API key provided');
    const res = await app.request.post('/api/llm/test').send({});
    expect(res.status).toBe(502);
    expect(res.body.error).toMatchObject({
      code: 'llm_failed',
      message: 'Неверный ключ API или нет доступа к модели — проверьте настройки',
    });
  });

  it('локальный провайдер проверяется без ключа', async () => {
    await enableLlm({ provider: 'ollama', baseUrl: 'http://llm.test/v1', model: 'llama3', apiKey: '' });
    llmHandler = async () => completion('ок');
    const res = await app.request.post('/api/llm/test').send({});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});

describe('/api/assistant/threads', () => {
  it('создаёт, перечисляет, отдаёт детали и удаляет потоки', async () => {
    const thread = await createThread('Первый диалог');
    expect(thread).toMatchObject({ title: 'Первый диалог' });

    const list = await app.request.get('/api/assistant/threads');
    expect((list.body as AssistantThread[]).map((item) => item.id)).toEqual([thread.id]);

    const details = await app.request.get(`/api/assistant/threads/${thread.id}`);
    expect(details.status).toBe(200);
    expect(details.body).toEqual({ thread, messages: [] });

    const removed = await app.request.delete(`/api/assistant/threads/${thread.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ ok: true });
    expect((await app.request.get(`/api/assistant/threads/${thread.id}`)).status).toBe(404);
    expect((await app.request.delete(`/api/assistant/threads/${thread.id}`)).status).toBe(404);
    expect((await app.request.get('/api/assistant/threads/nope')).body.error.message).toBe('Диалог не найден');
  });

  it('проверяет длину заголовка', async () => {
    const res = await app.request.post('/api/assistant/threads').send({ title: 'x'.repeat(201) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation');
  });
});

describe('/api/assistant/threads/:id/messages', () => {
  it('без настроенного LLM и с пустым сообщением — понятные ошибки 400', async () => {
    const thread = await createThread();
    const noLlm = await app.request.post(`/api/assistant/threads/${thread.id}/messages`).send({ message: 'Привет' });
    expect(noLlm.status).toBe(400);
    expect(noLlm.body.error).toMatchObject({ code: 'llm_not_configured' });

    await enableLlm();
    const empty = await app.request.post(`/api/assistant/threads/${thread.id}/messages`).send({ message: '   ' });
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('validation');

    const missing = await app.request.post('/api/assistant/threads/nope/messages').send({ message: 'Привет' });
    expect(missing.status).toBe(404);
    expect(missing.body.error.message).toBe('Диалог не найден');
  });

  it('отвечает потоком SSE, вызывает инструмент и сохраняет историю', async () => {
    await enableLlm();
    const thread = await createThread();
    const changed = vi.spyOn(app.ctx.sse, 'changed');
    const requests: string[] = [];
    llmHandler = async (_url, init) => {
      const body = String(init?.body ?? '');
      requests.push(body);
      if (body.includes('"role":"tool"')) {
        return streamResponse([chunk({ content: 'Готово: задача создана.' }), chunk({}, 'stop'), 'data: [DONE]\n\n']);
      }
      return streamResponse([
        chunk({ role: 'assistant', content: 'Сейчас создам задачу. ' }),
        chunk({
          tool_calls: [
            { index: 0, id: 'call_1', type: 'function', function: { name: 'create_task', arguments: '{"title":"Купить хлеб"' } },
          ],
        }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: ',"priority":2}' } }] }),
        chunk({}, 'tool_calls'),
        'data: [DONE]\n\n',
      ]);
    };

    const text = await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/assistant/threads/${thread.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Создай задачу купить хлеб' }),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      return readAll(response);
    });

    const events = parseEvents(text);
    const kinds = events.map((item) => item.event);
    expect(kinds).toContain('delta');
    expect(kinds).toContain('tool');
    expect(kinds.at(-1)).toBe('done');
    const tool = events.find((item) => item.event === 'tool')!.data as {
      name: string;
      ok: boolean;
      summary: string;
      links: Array<{ label: string; href: string }>;
    };
    expect(tool).toMatchObject({ name: 'create_task', ok: true, summary: 'Создана задача «Купить хлеб»' });
    const done = events.find((item) => item.event === 'done')!.data as AssistantMessage;
    expect(done.content).toBe('Сейчас создам задачу. Готово: задача создана.');
    expect(done.toolCalls).toHaveLength(1);
    expect(changed).toHaveBeenCalledWith('task');
    expect(requests).toHaveLength(2);

    const tasks = (await app.request.get('/api/tasks')).body as Task[];
    expect(tasks.map((task) => task.title)).toEqual(['Купить хлеб']);
    expect(tool.links).toEqual([{ label: 'Открыть задачу', href: `/tasks?open=${tasks[0].id}` }]);

    const details = (await app.request.get(`/api/assistant/threads/${thread.id}`)).body as AssistantThreadDetails;
    expect(details.thread.title).toBe('Создай задачу купить хлеб');
    expect(details.messages.map((item) => item.role)).toEqual(['user', 'assistant']);
    expect(details.messages[1].content).toBe(done.content);
    expect(details.messages[1].toolCalls[0]).toMatchObject({ name: 'create_task', ok: true });
  });

  it('при отмене соединения сохраняет частичный ответ', async () => {
    await enableLlm();
    const thread = await createThread();
    llmHandler = async (_url, init) =>
      streamResponse([chunk({ role: 'assistant', content: 'Частичный ответ' })], init, true);

    await withServer(async (baseUrl) => {
      const controller = new AbortController();
      const response = await fetch(`${baseUrl}/api/assistant/threads/${thread.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Расскажи подробно' }),
        signal: controller.signal,
      });
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let received = '';
      while (!received.includes('"text":"Частичный ответ"')) {
        const { value, done } = await reader.read();
        if (done) break;
        received += decoder.decode(value, { stream: true });
      }
      expect(received).toContain('"text":"Частичный ответ"');
      controller.abort();
      await reader.cancel().catch(() => undefined);
    });

    await vi.waitFor(
      async () => {
        const details = (await app.request.get(`/api/assistant/threads/${thread.id}`)).body as AssistantThreadDetails;
        expect(details.messages).toHaveLength(2);
        expect(details.messages[1]).toMatchObject({ role: 'assistant', content: 'Частичный ответ', error: null });
      },
      { timeout: 5000, interval: 50 },
    );
  });

  it('ошибка модели приходит событием error и сохраняется в сообщении', async () => {
    await enableLlm();
    const thread = await createThread();
    llmHandler = async () => errorResponse(401, 'Incorrect API key provided');

    const text = await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/assistant/threads/${thread.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Привет' }),
      });
      return readAll(response);
    });

    const events = parseEvents(text);
    expect(events.map((item) => item.event)).toEqual(['error']);
    const error = events[0].data as { error: string; message: AssistantMessage };
    expect(error.error).toBe('Неверный ключ API или нет доступа к модели — проверьте настройки');
    expect(error.message.error).toBe(error.error);

    const details = (await app.request.get(`/api/assistant/threads/${thread.id}`)).body as AssistantThreadDetails;
    expect(details.messages.map((item) => item.role)).toEqual(['user', 'assistant']);
    expect(details.messages[1].error).toBe(error.error);
  });
});

describe('/api/assistant/minutes', () => {
  it('без настроек — 400, с настройками — протокол встречи', async () => {
    const noLlm = await app.request.post('/api/assistant/minutes').send({ text: 'Обсудили запуск.' });
    expect(noLlm.status).toBe(400);
    expect(noLlm.body.error.code).toBe('llm_not_configured');

    const invalid = await app.request.post('/api/assistant/minutes').send({ text: '   ' });
    expect(invalid.status).toBe(400);

    await enableLlm();
    llmHandler = async () =>
      completion(
        '{"summary":"Обсудили запуск.","decisions":["Запускаем 1 апреля."],"actionItems":[{"title":"Подготовить отчёт","assignee":"Анна","dueDate":"2026-04-01"}]}',
      );
    const res = await app.request.post('/api/assistant/minutes').send({
      text: 'Анна подготовит отчёт к 1 апреля, запуск 1 апреля.',
      eventTitle: 'Планёрка',
      eventStart: '2026-03-10T09:00:00.000Z',
      participants: ['Анна'],
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      summary: 'Обсудили запуск.',
      decisions: ['Запускаем 1 апреля.'],
      actionItems: [{ title: 'Подготовить отчёт', assignee: 'Анна', dueDate: '2026-04-01' }],
    });
  });

  it('неразборчивый ответ модели — 502, ошибка ключа — 502', async () => {
    await enableLlm();
    llmHandler = async () => completion('Не JSON');
    const broken = await app.request.post('/api/assistant/minutes').send({ text: 'Заметки встречи' });
    expect(broken.status).toBe(502);
    expect(broken.body.error).toMatchObject({
      code: 'llm_failed',
      message: 'Не удалось разобрать ответ ассистента — попробуйте ещё раз',
    });

    llmHandler = async () => errorResponse(401, 'Incorrect API key provided');
    const denied = await app.request.post('/api/assistant/minutes').send({ text: 'Заметки встречи' });
    expect(denied.status).toBe(502);
    expect(denied.body.error.message).toBe('Неверный ключ API или нет доступа к модели — проверьте настройки');
  });
});
