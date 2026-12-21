import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMemoryDatabase, type DB } from '../../server/db';
import type { AppContext } from '../../server/lib/context';
import { ApiError } from '../../server/lib/http';
import { silentLogger } from '../../server/lib/logger';
import { SseHub } from '../../server/lib/sse';
import {
  buildMinutes,
  createThread,
  deleteThread,
  getMessages,
  getThread,
  listThreads,
  parseMinutesResponse,
  runAssistantTurn,
} from '../../server/services/assistant';
import { executeAssistantTool, type AssistantToolCallResult } from '../../server/services/assistantTools';
import { createHabit } from '../../server/services/habits';
import { isLocalLlm, llmConfigError, llmErrorMessage, resolveLlmSettings, testLlm } from '../../server/services/llm';
import { getSettings, updateSettings } from '../../server/services/settings';
import { listTasks } from '../../server/services/tasks';
import type { ToolCallRecord } from '../../shared/types';

let db: DB;

type FetchFn = typeof fetch;

beforeEach(() => {
  db = openMemoryDatabase();
});

afterEach(() => {
  db.close();
});

function makeCtx(): AppContext {
  return {
    db,
    root: process.cwd(),
    dataDir: process.cwd(),
    isDev: true,
    schemaVersion: 2,
    sse: new SseHub(),
    log: silentLogger,
  };
}

function configure(llm: { provider?: string; baseUrl?: string; model?: string; apiKey?: string } = {}): void {
  updateSettings(db, {
    llm: {
      provider: llm.provider ?? 'custom',
      baseUrl: llm.baseUrl ?? 'http://llm.test/v1',
      model: llm.model ?? 'test-model',
      apiKey: llm.apiKey ?? 'sk-test',
    },
  });
}

/** Подменяет fetch: получает URL строкой и возвращает промис ответа. */
function fetchOf(impl: (url: string, init?: RequestInit) => Promise<Response>): FetchFn {
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return impl(url, init);
  }) as FetchFn;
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

/** Событие потока чата в формате OpenAI SSE. */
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

const run = (ctx: AppContext, name: string, args: unknown): Promise<AssistantToolCallResult> =>
  executeAssistantTool(ctx, {
    id: 'call_test',
    name,
    arguments: typeof args === 'string' ? args : JSON.stringify(args),
  });

describe('LLM: настройки и проверка соединения', () => {
  it('подсказывает, что не заполнено, и отличает локальные модели', () => {
    configure({ model: '', apiKey: '' });
    expect(llmConfigError(getSettings(db).llm)).toBe('Укажите модель ассистента в настройках');
    configure({ apiKey: '' });
    expect(llmConfigError(getSettings(db).llm)).toBe('Укажите ключ API ассистента в настройках');
    configure({ apiKey: 'sk-test' });
    expect(llmConfigError(getSettings(db).llm)).toBeNull();

    expect(isLocalLlm({ provider: 'ollama', baseUrl: '' })).toBe(true);
    expect(isLocalLlm({ provider: 'lmstudio', baseUrl: 'https://example.com/v1' })).toBe(true);
    expect(isLocalLlm({ provider: 'custom', baseUrl: 'http://127.0.0.1:1234/v1' })).toBe(true);
    expect(isLocalLlm({ provider: 'custom', baseUrl: 'https://api.openai.com/v1' })).toBe(false);
    expect(isLocalLlm({ provider: 'custom', baseUrl: 'не адрес' })).toBe(false);
  });

  it('незаполненные поля проверки берутся из сохранённых настроек, пустой ключ — явная очистка', () => {
    configure({ apiKey: 'sk-saved' });
    const saved = getSettings(db).llm;
    expect(resolveLlmSettings(saved, {})).toEqual(saved);
    expect(resolveLlmSettings(saved, { apiKey: '', model: ' m2 ', baseUrl: ' http://localhost:1/v1 ' })).toMatchObject({
      apiKey: '',
      model: 'm2',
      baseUrl: 'http://localhost:1/v1',
      provider: saved.provider,
    });
  });

  it('testLlm: локальная модель работает без ключа, запрос идёт в /chat/completions', async () => {
    configure({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'llama3', apiKey: '' });
    const requests: Array<{ url: string; body: string }> = [];
    const fetchFn = fetchOf(async (url, init) => {
      requests.push({ url, body: String(init?.body ?? '') });
      return completion('ок');
    });
    await testLlm(db, {}, fetchFn);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('http://localhost:11434/v1/chat/completions');
    expect(JSON.parse(requests[0].body)).toMatchObject({ model: 'llama3', temperature: 0 });
  });

  it('testLlm: явный пустой ключ в проверке не даёт взять сохранённый', async () => {
    configure({ apiKey: 'sk-saved' });
    await expect(testLlm(db, { apiKey: '' })).rejects.toMatchObject({ status: 400, code: 'llm_not_configured' });

    const requests: string[] = [];
    const fetchFn = fetchOf(async (_url, init) => {
      requests.push(String(init?.body ?? ''));
      return completion('ок');
    });
    await testLlm(db, { model: 'override-model', baseUrl: 'http://localhost:9999/v1' }, fetchFn);
    expect(JSON.parse(requests[0])).toMatchObject({ model: 'override-model' });
  });

  it('ошибки ключа и сети превращаются в ApiError 502 с понятным текстом', async () => {
    configure({ apiKey: 'sk-bad' });
    const unauthorized = fetchOf(async () => errorResponse(401, 'Incorrect API key provided'));
    await expect(testLlm(db, {}, unauthorized)).rejects.toMatchObject({
      status: 502,
      code: 'llm_failed',
      message: 'Неверный ключ API или нет доступа к модели — проверьте настройки',
    });

    const offline = fetchOf(() => Promise.reject(new TypeError('fetch failed')));
    await expect(testLlm(db, {}, offline)).rejects.toMatchObject({
      status: 502,
      code: 'llm_failed',
      message: 'Не удалось подключиться к LLM — проверьте Base URL и доступ к сети',
    });
    expect(llmErrorMessage(new Error('boom'))).toBe('Ошибка LLM: boom');
    expect(llmErrorMessage('строка')).toBe('Ошибка LLM');
  });
});

describe('Ассистент: потоки и диалог', () => {
  it('потоки создаются, перечисляются и удаляются', () => {
    const first = createThread(db, { title: 'Первый' });
    const second = createThread(db, {});
    expect(listThreads(db).map((thread) => thread.id).sort()).toEqual([first.id, second.id].sort());
    expect(deleteThread(db, first.id)).toBe(true);
    expect(getThread(db, first.id)).toBeNull();
    expect(deleteThread(db, first.id)).toBe(false);
    expect(listThreads(db).map((thread) => thread.id)).toEqual([second.id]);
  });

  it('стримит ответ, вызывает инструмент, сохраняет историю и шлёт сигнал об изменении', async () => {
    configure();
    const ctx = makeCtx();
    const changed = vi.spyOn(ctx.sse, 'changed');
    const thread = createThread(db, {});
    const requests: string[] = [];
    const fetchFn = fetchOf(async (_url, init) => {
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
    });

    const events: Array<{ event: string; data: unknown }> = [];
    const message = await runAssistantTurn(ctx, thread.id, 'Создай задачу купить хлеб', {
      fetchFn,
      onEvent: (event, data) => events.push({ event, data }),
    });

    expect(message?.content).toBe('Сейчас создам задачу. Готово: задача создана.');
    const tool = message!.toolCalls[0] as ToolCallRecord;
    expect(tool).toMatchObject({ name: 'create_task', ok: true, summary: 'Создана задача «Купить хлеб»', changed: 'task' });
    const tasks = listTasks(db);
    expect(tasks.map((task) => task.title)).toEqual(['Купить хлеб']);
    expect(tasks[0].priority).toBe(2);
    expect(tool.links).toEqual([{ label: 'Открыть задачу', href: `/tasks?open=${tasks[0].id}` }]);
    expect(changed).toHaveBeenCalledWith('task');

    expect(requests).toHaveLength(2);
    expect(requests[0]).toContain('"stream":true');
    expect(requests[1]).toContain('Создана задача «Купить хлеб»');
    expect(getThread(db, thread.id)?.title).toBe('Создай задачу купить хлеб');

    const stored = getMessages(db, thread.id);
    expect(stored.map((item) => item.role)).toEqual(['user', 'assistant']);
    expect(stored[1].content).toBe(message!.content);
    expect(stored[1].toolCalls).toEqual(message!.toolCalls);
    expect(events.map((item) => item.event)).toContain('tool');
    expect(events.at(-1)?.event).toBe('done');
    const deltas = events.filter((item) => item.event === 'delta').map((item) => (item.data as { text: string }).text);
    expect(deltas.join('')).toBe(message!.content);
  });

  it('остановка генерации сохраняет частичный ответ', async () => {
    configure();
    const ctx = makeCtx();
    const thread = createThread(db, {});
    const controller = new AbortController();
    const fetchFn = fetchOf(async (_url, init) => streamResponse([chunk({ role: 'assistant', content: 'Начинаю отвечать' })], init, true));
    const events: string[] = [];
    const message = await runAssistantTurn(ctx, thread.id, 'Расскажи', {
      fetchFn,
      signal: controller.signal,
      onEvent: (event) => {
        events.push(event);
        if (event === 'delta') controller.abort();
      },
    });
    expect(message).toMatchObject({ role: 'assistant', content: 'Начинаю отвечать', error: null });
    expect(events).toEqual(['delta']);
    expect(getMessages(db, thread.id).map((item) => item.content)).toEqual(['Расскажи', 'Начинаю отвечать']);
  });

  it('ошибка модели сохраняется в сообщении и приходит событием error', async () => {
    configure({ apiKey: 'sk-bad' });
    const ctx = makeCtx();
    const thread = createThread(db, {});
    const fetchFn = fetchOf(async () => errorResponse(401, 'Incorrect API key provided'));
    const events: string[] = [];
    await runAssistantTurn(ctx, thread.id, 'Привет', {
      fetchFn,
      onEvent: (event) => events.push(event),
    });
    const stored = getMessages(db, thread.id);
    expect(stored.map((item) => item.role)).toEqual(['user', 'assistant']);
    expect(stored[1].error).toBe('Неверный ключ API или нет доступа к модели — проверьте настройки');
    expect(events).toEqual(['error']);
  });

  it('без ключа сообщение пользователя не сохраняется', async () => {
    configure({ apiKey: '' });
    const ctx = makeCtx();
    const thread = createThread(db, {});
    await expect(runAssistantTurn(ctx, thread.id, 'Привет')).rejects.toMatchObject({ status: 400, code: 'llm_not_configured' });
    expect(getMessages(db, thread.id)).toEqual([]);
    expect(getThread(db, thread.id)?.title).toBe('');
  });
});

describe('Ассистент: инструменты', () => {
  it('проверяет аргументы и сообщает об ошибках понятным текстом', async () => {
    const ctx = makeCtx();
    const badJson = await executeAssistantTool(ctx, { id: '1', name: 'create_task', arguments: '{"title":' });
    expect(badJson.outcome).toMatchObject({ ok: false, summary: 'Аргументы инструмента — некорректный JSON' });
    expect(badJson.record.ok).toBe(false);

    const missing = await run(ctx, 'create_task', {});
    expect(missing.outcome.ok).toBe(false);
    expect(missing.outcome.summary).toContain('title: Укажите название');

    const unknown = await run(ctx, 'delete_universe', {});
    expect(unknown.outcome.summary).toBe('Неизвестный инструмент: delete_universe');

    const missingTask = await run(ctx, 'update_task', { id: 'nope', title: 'Другое' });
    expect(missingTask.outcome).toMatchObject({ ok: false, summary: 'Задача не найдена' });
    expect(listTasks(db)).toEqual([]);
  });

  it('создаёт, изменяет и завершает задачи со ссылками и сигналом об изменении', async () => {
    const ctx = makeCtx();
    const changed = vi.spyOn(ctx.sse, 'changed');
    const created = await run(ctx, 'create_task', { title: 'Позвонить клиенту', priority: 3, dueDate: '2026-04-01' });
    expect(created.outcome.ok).toBe(true);
    expect(created.record).toMatchObject({
      name: 'create_task',
      ok: true,
      summary: 'Создана задача «Позвонить клиенту»',
      changed: 'task',
    });
    const taskId = (created.outcome.data as { id: string }).id;
    expect(created.record.links).toEqual([{ label: 'Открыть задачу', href: `/tasks?open=${taskId}` }]);
    expect(changed).toHaveBeenCalledWith('task');
    expect(JSON.parse(created.content)).toMatchObject({
      ok: true,
      summary: 'Создана задача «Позвонить клиенту»',
      data: { id: taskId, priority: 3 },
    });

    const updated = await run(ctx, 'update_task', { id: taskId, title: 'Позвонить клиенту утром', status: 'doing' });
    expect(updated.outcome).toMatchObject({ ok: true, summary: 'Изменена задача «Позвонить клиенту утром»' });
    expect(listTasks(db)[0]).toMatchObject({ title: 'Позвонить клиенту утром', status: 'doing' });

    const completed = await run(ctx, 'complete_task', { id: taskId });
    expect(completed.outcome).toMatchObject({ ok: true, summary: 'Задача «Позвонить клиенту утром» выполнена' });
    expect(listTasks(db, { statuses: ['done'] }).map((task) => task.title)).toEqual(['Позвонить клиенту утром']);

    const listed = await run(ctx, 'list_tasks', { status: 'done' });
    expect((listed.outcome.data as { tasks: Array<{ id: string }> }).tasks.map((task) => task.id)).toEqual([taskId]);
  });

  it('работает с событиями, проектами, заметками и привычками', async () => {
    const ctx = makeCtx();
    const start = new Date(2026, 3, 5, 10, 0).toISOString();
    const end = new Date(2026, 3, 5, 11, 0).toISOString();
    const event = await run(ctx, 'create_event', { title: 'Созвон', kind: 'meeting', startAt: start, endAt: end });
    expect(event.outcome.ok).toBe(true);
    expect(event.record.links).toEqual([{ label: 'Открыть в календаре', href: '/calendar?view=day&date=2026-04-05' }]);
    const events = await run(ctx, 'list_events', { from: '2026-04-05', to: '2026-04-05' });
    expect((events.outcome.data as { events: Array<{ title: string }> }).events.map((item) => item.title)).toEqual(['Созвон']);

    const project = await run(ctx, 'create_project', { title: 'Запуск' });
    const projectId = (project.outcome.data as { id: string }).id;
    expect(project.record.links).toEqual([{ label: 'Открыть проект', href: `/projects/${projectId}` }]);
    const projects = await run(ctx, 'list_projects', {});
    expect((projects.outcome.data as { projects: Array<{ id: string }> }).projects.map((item) => item.id)).toEqual([projectId]);

    const note = await run(ctx, 'create_note', { title: 'Идея', body: 'Текст заметки', projectId });
    const noteId = (note.outcome.data as { id: string }).id;
    expect(note.record.links).toEqual([{ label: 'Открыть заметку', href: `/notes/${noteId}` }]);
    const notes = await run(ctx, 'list_notes', { search: 'Текст' });
    expect((notes.outcome.data as { notes: Array<{ id: string }> }).notes.map((item) => item.id)).toEqual([noteId]);

    createHabit(db, { title: 'Читать' });
    const habit = await run(ctx, 'check_habit', { title: 'читать' });
    expect(habit.outcome.ok).toBe(true);
    expect(habit.record.changed).toBe('habit');
    expect(habit.outcome.summary).toContain('Отмечена привычка «Читать»');
    const habits = await run(ctx, 'list_habits', {});
    const habitItem = (habits.outcome.data as { habits: Array<{ title: string; checkedToday: boolean }> }).habits[0];
    expect(habitItem).toMatchObject({ title: 'Читать', checkedToday: true });
  });

  it('входящие, погода без города и предпросмотр авторасписания', async () => {
    const ctx = makeCtx();
    await run(ctx, 'create_task', { title: 'Разобрать входящие' });
    const inbox = await run(ctx, 'get_inbox', {});
    expect(inbox.outcome).toMatchObject({ ok: true, summary: 'Во входящих: задач 1, заметок 0' });
    expect(inbox.record.links).toEqual([
      { label: 'Задачи во входящих', href: '/tasks?scope=inbox' },
      { label: 'Заметки во входящих', href: '/notes?filter=inbox' },
    ]);

    const weather = await run(ctx, 'get_weather', {});
    expect(weather.outcome).toMatchObject({ ok: false, summary: 'Город не выбран в настройках' });

    const plan = await run(ctx, 'auto_plan', { from: '2026-04-06', to: '2026-04-07' });
    expect(plan.outcome.ok).toBe(true);
    expect(plan.outcome.data).toMatchObject({ preview: true, from: '2026-04-06', to: '2026-04-07' });
  });
});

describe('Протокол встречи', () => {
  it('разбирает JSON из ответа модели, даже в разметке Markdown', () => {
    const minutes = parseMinutesResponse(
      '```json\n{"summary":"Итоги.","decisions":["Решили так."],"actionItems":[{"title":"Сделать отчёт","assignee":" Анна ","dueDate":"2026-04-01"},{"title":"Позвонить","assignee":null,"dueDate":"завтра"}]}\n```',
    );
    expect(minutes).toEqual({
      summary: 'Итоги.',
      decisions: ['Решили так.'],
      actionItems: [
        { title: 'Сделать отчёт', assignee: 'Анна', dueDate: '2026-04-01' },
        { title: 'Позвонить', assignee: null, dueDate: null },
      ],
    });
    expect(parseMinutesResponse('{"summary":"Коротко"}')).toEqual({ summary: 'Коротко', decisions: [], actionItems: [] });
    expect(() => parseMinutesResponse('Не JSON')).toThrow('Не удалось разобрать ответ ассистента');
    expect(() => parseMinutesResponse('{"summary":""}')).toThrow(ApiError);
    expect(() => parseMinutesResponse('{"decisions":["x"]}')).toThrow(ApiError);
  });

  it('buildMinutes передаёт модели контекст встречи и возвращает протокол', async () => {
    configure();
    const start = new Date(2026, 2, 10, 12).toISOString();
    let sentBody = '';
    const fetchFn = fetchOf(async (_url, init) => {
      sentBody = String(init?.body ?? '');
      return completion(
        '{"summary":"Обсудили запуск.","decisions":["Запускаем 1 апреля."],"actionItems":[{"title":"Подготовить отчёт","assignee":"Анна","dueDate":"2026-04-01"}]}',
      );
    });
    const minutes = await buildMinutes(
      db,
      { text: 'Обсудили запуск, Анна подготовит отчёт к 1 апреля.', eventTitle: 'Планёрка', eventStart: start, participants: ['Анна'] },
      fetchFn,
    );
    expect(minutes).toEqual({
      summary: 'Обсудили запуск.',
      decisions: ['Запускаем 1 апреля.'],
      actionItems: [{ title: 'Подготовить отчёт', assignee: 'Анна', dueDate: '2026-04-01' }],
    });
    const sent = JSON.parse(sentBody) as { messages: Array<{ role: string; content: string }>; temperature: number };
    expect(sent.temperature).toBe(0.2);
    expect(sent.messages[0].content).toContain('Планёрка');
    expect(sent.messages[0].content).toContain('2026-03-10');
    expect(sent.messages[0].content).toContain('Анна');
    expect(sent.messages[1]).toEqual({ role: 'user', content: 'Обсудили запуск, Анна подготовит отчёт к 1 апреля.' });
  });

  it('buildMinutes: без настроек — 400, неразборчивый ответ — 502', async () => {
    await expect(buildMinutes(db, { text: 'Заметки' })).rejects.toMatchObject({ status: 400, code: 'llm_not_configured' });
    configure();
    const broken = fetchOf(async () => completion('Извините, не могу помочь'));
    await expect(buildMinutes(db, { text: 'Заметки' }, broken)).rejects.toMatchObject({ status: 502, code: 'llm_failed' });
  });
});
