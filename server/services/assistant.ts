import { format } from 'date-fns';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import { z } from 'zod';
import type { DB } from '../db';
import type { AppContext } from '../lib/context';
import { ApiError, notFound } from '../lib/http';
import { DEFAULT_SYSTEM_PROMPT, type Settings } from '../../shared/settings';
import type {
  AssistantMessage,
  AssistantThread,
  AssistantThreadDetails,
  MeetingMinutes,
  ToolCallRecord,
} from '../../shared/types';
import { toLocalDate } from '../../shared/recurrence';
import { isValidDateString } from '../../shared/validate';
import { uid } from '../../shared/utils';
import { ASSISTANT_TOOLS, executeAssistantTool } from './assistantTools';
import { assertLlmReady, createLlmClient, llmErrorMessage, toLlmApiError } from './llm';
import { getSettings, todayLocal } from './settings';

const MAX_ROUNDS = 8;
const MAX_HISTORY_MESSAGES = 40;
const TITLE_MAX_LENGTH = 60;

// --- Потоки и сообщения -------------------------------------------------------

interface ThreadRow {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  thread_id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_calls: string;
  error: string | null;
  created_at: string;
}

function toThread(row: ThreadRow): AssistantThread {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseToolCalls(raw: string): ToolCallRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const result: ToolCallRecord[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Partial<ToolCallRecord>;
    if (typeof record.id !== 'string' || typeof record.name !== 'string') continue;
    result.push({
      id: record.id,
      name: record.name,
      args: record.args && typeof record.args === 'object' ? record.args : {},
      result: typeof record.result === 'string' ? record.result : '',
      ok: Boolean(record.ok),
      summary: typeof record.summary === 'string' ? record.summary : record.name,
      links: Array.isArray(record.links) ? record.links.filter((link) => link && typeof link.href === 'string') : [],
      ...(record.changed ? { changed: record.changed } : {}),
    });
  }
  return result;
}

function toMessage(row: MessageRow): AssistantMessage {
  return {
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    content: row.content,
    toolCalls: parseToolCalls(row.tool_calls),
    createdAt: row.created_at,
    error: row.error,
  };
}

export function listThreads(db: DB): AssistantThread[] {
  const rows = db
    .prepare('SELECT id, title, created_at, updated_at FROM assistant_threads ORDER BY updated_at DESC, created_at DESC')
    .all() as unknown as ThreadRow[];
  return rows.map(toThread);
}

export function getThread(db: DB, id: string): AssistantThread | null {
  const row = db.prepare('SELECT id, title, created_at, updated_at FROM assistant_threads WHERE id = ?').get(id) as
    | ThreadRow
    | undefined;
  return row ? toThread(row) : null;
}

export function createThread(db: DB, input: { title?: string } = {}): AssistantThread {
  const now = new Date().toISOString();
  const id = uid();
  const title = input.title?.trim() ?? '';
  db.prepare('INSERT INTO assistant_threads (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)').run(id, title, now, now);
  return { id, title, createdAt: now, updatedAt: now };
}

export function deleteThread(db: DB, id: string): boolean {
  const result = db.prepare('DELETE FROM assistant_threads WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function getMessages(db: DB, threadId: string): AssistantMessage[] {
  const rows = db
    .prepare(
      'SELECT id, thread_id, role, content, tool_calls, error, created_at FROM assistant_messages WHERE thread_id = ? ORDER BY created_at, rowid',
    )
    .all(threadId) as unknown as MessageRow[];
  return rows.map(toMessage);
}

export function getThreadDetails(db: DB, id: string): AssistantThreadDetails | null {
  const thread = getThread(db, id);
  if (!thread) return null;
  return { thread, messages: getMessages(db, id) };
}

export function addMessage(
  db: DB,
  threadId: string,
  role: 'user' | 'assistant',
  content: string,
  toolCalls: ToolCallRecord[] = [],
  error: string | null = null,
): AssistantMessage {
  const now = new Date().toISOString();
  const id = uid();
  db.prepare(
    'INSERT INTO assistant_messages (id, thread_id, role, content, tool_calls, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, threadId, role, content, JSON.stringify(toolCalls), error, now);
  db.prepare('UPDATE assistant_threads SET updated_at = ? WHERE id = ?').run(now, threadId);
  return { id, threadId, role, content, toolCalls, createdAt: now, error };
}

function titleFromMessage(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > TITLE_MAX_LENGTH ? `${oneLine.slice(0, TITLE_MAX_LENGTH - 1)}…` : oneLine;
}

// --- Диалог с ассистентом -----------------------------------------------------

function buildSystemPrompt(settings: Settings): string {
  const now = new Date();
  const offset = format(now, 'xxx');
  const human = new Intl.DateTimeFormat('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);
  const lines = [settings.llm.systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT];
  lines.push('');
  lines.push(
    `Контекст сервера: сейчас ${human}. Локальное время в ISO: ${format(now, 'yyyy-MM-dd')}T${format(now, 'HH:mm:ss')}${offset}.`,
  );
  if (settings.userName.trim()) lines.push(`Пользователя зовут ${settings.userName.trim()}.`);
  if (settings.city) lines.push(`Город пользователя: ${settings.city.name}.`);
  lines.push(
    'При создании событий и тайм-блоков указывай время в ISO 8601 с тем же смещением часового пояса, что и в контексте выше. Даты без времени — в формате ГГГГ-ММ-ДД.',
  );
  return lines.join('\n');
}

function historyMessages(db: DB, threadId: string): ChatCompletionMessageParam[] {
  const messages: ChatCompletionMessageParam[] = [];
  for (const message of getMessages(db, threadId)) {
    if (message.content.trim() === '') continue;
    if (message.role === 'user') messages.push({ role: 'user', content: message.content });
    else messages.push({ role: 'assistant', content: message.content });
  }
  return messages.slice(-MAX_HISTORY_MESSAGES);
}

export type AssistantStreamEventName = 'delta' | 'tool' | 'done' | 'error';

export interface AssistantTurnOptions {
  signal?: AbortSignal;
  onEvent?: (event: AssistantStreamEventName, data: unknown) => void;
  fetchFn?: typeof fetch;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!(error instanceof Error)) return false;
  return error.name === 'AbortError' || error.name === 'APIUserAbortError';
}

/**
 * Проводит один ход диалога: сохраняет сообщение пользователя, стримит ответ модели,
 * выполняет вызовы инструментов и сохраняет ответ ассистента (в том числе частичный при отмене).
 */
export async function runAssistantTurn(
  ctx: AppContext,
  threadId: string,
  userText: string,
  options: AssistantTurnOptions = {},
): Promise<AssistantMessage | null> {
  const db = ctx.db;
  const settings = getSettings(db);
  const llm = settings.llm;
  assertLlmReady(llm);

  const thread = getThread(db, threadId);
  if (!thread) throw notFound('Диалог не найден');

  if (thread.title.trim() === '') {
    db.prepare('UPDATE assistant_threads SET title = ? WHERE id = ?').run(titleFromMessage(userText), threadId);
  }
  addMessage(db, threadId, 'user', userText);

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: buildSystemPrompt(settings) },
    ...historyMessages(db, threadId),
  ];
  const client = createLlmClient(llm, options.fetchFn ?? fetch);
  const signal = options.signal;
  const emit = (event: AssistantStreamEventName, data: unknown) => {
    options.onEvent?.(event, data);
  };

  let content = '';
  const records: ToolCallRecord[] = [];
  let streamError: string | null = null;
  let aborted = Boolean(signal?.aborted);

  const emitDelta = (text: string) => {
    if (text === '') return;
    content += text;
    emit('delta', { text });
  };

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      if (signal?.aborted) {
        aborted = true;
        break;
      }
      const stream = await client.chat.completions.create(
        {
          model: llm.model.trim(),
          messages,
          tools: ASSISTANT_TOOLS as ChatCompletionTool[],
          temperature: llm.temperature,
          stream: true,
        },
        signal ? { signal } : undefined,
      );

      const partialCalls = new Map<number, { id: string; name: string; args: string }>();
      let roundText = '';
      for await (const chunk of stream) {
        if (signal?.aborted) {
          aborted = true;
          break;
        }
        const choice = chunk.choices[0];
        if (!choice) continue;
        const delta = choice.delta;
        if (delta?.content) {
          roundText += delta.content;
          emitDelta(delta.content);
        }
        for (const toolCall of delta?.tool_calls ?? []) {
          const index = toolCall.index ?? 0;
          const current = partialCalls.get(index) ?? { id: '', name: '', args: '' };
          if (toolCall.id) current.id = toolCall.id;
          if (toolCall.function?.name) current.name += toolCall.function.name;
          if (toolCall.function?.arguments) current.args += toolCall.function.arguments;
          partialCalls.set(index, current);
        }
      }
      if (signal?.aborted) aborted = true;
      if (aborted) break;
      if (partialCalls.size === 0) break;

      const calls = [...partialCalls.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([index, call]) => ({
          id: call.id || `call_${round}_${index}`,
          name: call.name,
          arguments: call.args || '{}',
        }));

      messages.push({
        role: 'assistant',
        content: roundText || null,
        tool_calls: calls.map((call) => ({
          id: call.id,
          type: 'function' as const,
          function: { name: call.name, arguments: call.arguments },
        })),
      });

      let executedAny = false;
      for (const call of calls) {
        if (signal?.aborted) {
          aborted = true;
          break;
        }
        const result = await executeAssistantTool(ctx, call, { fetchFn: options.fetchFn });
        records.push(result.record);
        executedAny = true;
        emit('tool', result.record);
        messages.push({ role: 'tool', tool_call_id: call.id, content: result.content });
      }
      if (aborted || !executedAny) break;

      // Перед ответом следующего круга отделяем его от текста-преамбулы
      if (content !== '' && !/\s$/.test(content)) emitDelta('\n\n');
    }
    if (!aborted && !signal?.aborted && content.trim() === '') emitDelta('Готово.');
  } catch (error) {
    if (isAbortError(error, signal)) {
      aborted = true;
    } else {
      streamError = llmErrorMessage(error);
      ctx.log.warn(`Ошибка LLM в диалоге ${threadId}: ${streamError}`);
    }
  }

  if (aborted || signal?.aborted) {
    if (content.trim() === '' && records.length === 0) return null;
    return addMessage(db, threadId, 'assistant', content.trimEnd(), records, null);
  }

  const saved = addMessage(db, threadId, 'assistant', content.trim(), records, streamError);
  if (streamError) emit('error', { error: streamError, message: saved });
  else emit('done', saved);
  return saved;
}

// --- Протокол встречи ---------------------------------------------------------

export interface MinutesInput {
  text: string;
  eventTitle?: string;
  eventStart?: string;
  participants?: string[];
}

const minutesResponseSchema = z.object({
  summary: z.string().trim().min(1).max(10_000),
  decisions: z.array(z.string().trim().min(1).max(2000)).max(50).optional().default([]),
  actionItems: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        assignee: z.string().trim().max(120).nullable().optional(),
        dueDate: z.string().nullable().optional(),
      }),
    )
    .max(50)
    .optional()
    .default([]),
});

/** Разбирает JSON-ответ модели с протоколом встречи; при ошибке — понятная 502. */
export function parseMinutesResponse(raw: string): MeetingMinutes {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  const badAnswer = (): ApiError => new ApiError(502, 'Не удалось разобрать ответ ассистента — попробуйте ещё раз', 'llm_failed');
  if (start < 0 || end <= start) throw badAnswer();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw badAnswer();
  }
  const result = minutesResponseSchema.safeParse(parsed);
  if (!result.success) throw badAnswer();
  const data = result.data;
  return {
    summary: data.summary.trim(),
    decisions: data.decisions.map((item) => item.trim()).filter(Boolean),
    actionItems: data.actionItems
      .map((item) => ({
        title: item.title.trim(),
        assignee: item.assignee?.trim() || null,
        dueDate: item.dueDate && isValidDateString(item.dueDate) ? item.dueDate : null,
      }))
      .filter((item) => item.title !== ''),
  };
}

/** Составляет протокол встречи по заметкам пользователя через LLM. */
export async function buildMinutes(db: DB, input: MinutesInput, fetchFn: typeof fetch = fetch): Promise<MeetingMinutes> {
  const settings = getSettings(db);
  const llm = settings.llm;
  assertLlmReady(llm);

  const meetingDate = input.eventStart ? toLocalDate(new Date(input.eventStart)) : todayLocal();
  const prompt = [
    'Ты — секретарь. Составь протокол встречи по заметкам пользователя.',
    'Верни строго JSON без пояснений и без Markdown-разметки в таком виде:',
    '{"summary":"...","decisions":["..."],"actionItems":[{"title":"...","assignee":"..."|null,"dueDate":"ГГГГ-ММ-ДД"|null}]}',
    'summary — краткие итоги 2–5 предложений; decisions — только принятые решения; actionItems — конкретные поручения.',
    'Если исполнитель или срок не названы, ставь null. Не выдумывай факты. Относительные сроки («завтра», «до пятницы») отсчитывай от даты встречи.',
    `Дата встречи: ${meetingDate}.`,
    ...(input.eventTitle ? [`Название встречи: ${input.eventTitle}.`] : []),
    ...(input.participants?.length ? [`Участники: ${input.participants.join(', ')}.`] : []),
  ].join('\n');

  const client = createLlmClient(llm, fetchFn);
  let raw: string;
  try {
    const response = await client.chat.completions.create({
      model: llm.model.trim(),
      temperature: 0.2,
      messages: [
        { role: 'system', content: prompt },
        { role: 'user', content: input.text },
      ],
    });
    raw = response.choices[0]?.message?.content ?? '';
  } catch (error) {
    throw toLlmApiError(error);
  }
  return parseMinutesResponse(raw);
}
