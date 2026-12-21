import OpenAI, { APIConnectionError, APIConnectionTimeoutError, APIError } from 'openai';
import type { DB } from '../db';
import { ApiError } from '../lib/http';
import type { LlmTestInput } from '../../shared/schemas';
import type { LlmSettings } from '../../shared/settings';
import { getSettings } from './settings';

const REQUEST_TIMEOUT_MS = 120_000;

/** Локальные провайдеры и адреса на этом компьютере работают без ключа API. */
export function isLocalLlm(settings: Pick<LlmSettings, 'provider' | 'baseUrl'>): boolean {
  if (settings.provider === 'ollama' || settings.provider === 'lmstudio') return true;
  try {
    const host = new URL(settings.baseUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

/** Текст проблемы в настройках LLM или null, если всё готово к работе. */
export function llmConfigError(settings: LlmSettings): string | null {
  if (settings.baseUrl.trim() === '') return 'Укажите Base URL ассистента в настройках';
  if (settings.model.trim() === '') return 'Укажите модель ассистента в настройках';
  if (!isLocalLlm(settings) && settings.apiKey.trim() === '') return 'Укажите ключ API ассистента в настройках';
  return null;
}

/** Проверяет, что LLM настроена; иначе — понятная ошибка 400. */
export function assertLlmReady(settings: LlmSettings): void {
  const error = llmConfigError(settings);
  if (error) throw new ApiError(400, error, 'llm_not_configured');
}

function trimBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

/** Настройки с учётом незаполненных полей из формы проверки соединения. */
export function resolveLlmSettings(settings: LlmSettings, overrides: LlmTestInput = {}): LlmSettings {
  return {
    provider: overrides.provider?.trim() || settings.provider,
    baseUrl: overrides.baseUrl !== undefined ? overrides.baseUrl.trim() : settings.baseUrl,
    model: overrides.model !== undefined ? overrides.model.trim() : settings.model,
    apiKey: overrides.apiKey !== undefined ? overrides.apiKey.trim() : settings.apiKey,
    systemPrompt: settings.systemPrompt,
    temperature: settings.temperature,
  };
}

/** Клиент OpenAI-совместимого API; без ключа для локальных моделей подставляется заглушка. */
export function createLlmClient(settings: LlmSettings, fetchFn: typeof fetch = fetch): OpenAI {
  const local = isLocalLlm(settings);
  return new OpenAI({
    apiKey: settings.apiKey.trim() || (local ? 'local' : ''),
    baseURL: trimBaseUrl(settings.baseUrl),
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries: 0,
    fetch: fetchFn,
  });
}

/** Превращает ошибку OpenAI SDK в понятное пользователю сообщение. */
export function llmErrorMessage(error: unknown): string {
  if (error instanceof APIConnectionTimeoutError) {
    return 'LLM не ответил вовремя — проверьте адрес и модель';
  }
  if (error instanceof APIConnectionError) {
    return 'Не удалось подключиться к LLM — проверьте Base URL и доступ к сети';
  }
  if (error instanceof APIError) {
    const status = error.status;
    if (status === 401 || status === 403) return 'Неверный ключ API или нет доступа к модели — проверьте настройки';
    if (status === 404) return 'Модель или адрес API не найдены — проверьте модель и Base URL';
    if (status === 429) return 'Лимит запросов исчерпан — попробуйте позже';
    if (status === 400) return `LLM отклонил запрос: ${error.message}`;
    return `Ошибка LLM${status ? ` (${status})` : ''}: ${error.message}`;
  }
  if (error instanceof Error) {
    if (error.name === 'APIConnectionTimeoutError' || error.name === 'TimeoutError') {
      return 'LLM не ответил вовремя — проверьте адрес и модель';
    }
    if (error.name === 'AbortError') return 'Запрос отменён';
    const code = (error as { cause?: { code?: string } }).cause?.code;
    if (code || /Connection error|fetch failed/i.test(error.message)) {
      return 'Не удалось подключиться к LLM — проверьте Base URL и доступ к сети';
    }
    return `Ошибка LLM: ${error.message}`;
  }
  return 'Ошибка LLM';
}

/** Ошибка LLM в виде ApiError 502 для обычных JSON-маршрутов. */
export function toLlmApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError(502, llmErrorMessage(error), 'llm_failed');
}

/** Минимальный запрос к модели для проверки соединения. */
export async function testLlm(db: DB, overrides: LlmTestInput = {}, fetchFn: typeof fetch = fetch): Promise<void> {
  const settings = resolveLlmSettings(getSettings(db).llm, overrides);
  assertLlmReady(settings);
  const client = createLlmClient(settings, fetchFn);
  try {
    const response = await client.chat.completions.create({
      model: settings.model.trim(),
      temperature: 0,
      messages: [{ role: 'user', content: 'Ответь одним словом: ок' }],
    });
    if (!response.choices[0]?.message) throw new Error('Пустой ответ модели');
  } catch (error) {
    throw toLlmApiError(error);
  }
}
