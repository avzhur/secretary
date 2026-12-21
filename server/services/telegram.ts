import { ProxyAgent } from 'undici';
import type { DB } from '../db';
import { ApiError, badRequest } from '../lib/http';
import type { TelegramSettings } from '../../shared/settings';
import { getSettings } from './settings';

const API_BASE = 'https://api.telegram.org';
const REQUEST_TIMEOUT_MS = 10_000;

export const TEST_TELEGRAM_MESSAGE = 'Проверка связи: «Секретарь» на связи.';

export function telegramUrl(botToken: string, method: string): string {
  return `${API_BASE}/bot${botToken}/${method}`;
}

/** Настроен ли Telegram для отправки сообщений. */
export function telegramReady(telegram: Pick<TelegramSettings, 'enabled' | 'botToken' | 'chatId'>): boolean {
  return telegram.enabled && telegram.botToken.trim().length > 0 && telegram.chatId.trim().length > 0;
}

/**
 * Отправляет сообщение в Telegram от имени бота. Если в настройках указан прокси,
 * запрос идёт через ProxyAgent из undici. Ошибки сети и API превращаются в ApiError 502.
 */
export async function sendTelegramMessage(
  settings: Pick<TelegramSettings, 'botToken' | 'chatId' | 'proxyUrl'>,
  text: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const botToken = settings.botToken.trim();
  const chatId = settings.chatId.trim();
  if (!botToken || !chatId) throw badRequest('Укажите токен бота и chat_id');

  const proxyUrl = settings.proxyUrl.trim();
  let agent: ProxyAgent | null = null;
  if (proxyUrl) agent = new ProxyAgent(proxyUrl);

  try {
    const init: RequestInit & { dispatcher?: ProxyAgent } = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    };
    if (agent) init.dispatcher = agent;
    const response = await fetchFn(telegramUrl(botToken, 'sendMessage'), init);
    const data = (await response.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!response.ok || !data?.ok) {
      throw new ApiError(
        502,
        `Telegram: ${data?.description ?? `ошибка ${response.status}`}`,
        'telegram_failed',
      );
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const reason = err instanceof Error && err.message ? err.message : 'сеть недоступна';
    throw new ApiError(502, `Не удалось связаться с Telegram: ${reason}`, 'telegram_failed');
  } finally {
    if (agent) await agent.close().catch(() => undefined);
  }
}

/** Тестовое сообщение с переданными или сохранёнными токеном и chat_id. */
export async function sendTestMessage(
  db: DB,
  overrides: { botToken?: string; chatId?: string } = {},
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const { telegram } = getSettings(db);
  const botToken = overrides.botToken?.trim() || telegram.botToken;
  const chatId = overrides.chatId?.trim() || telegram.chatId;
  if (!botToken || !chatId) throw badRequest('Укажите токен бота и chat_id');
  await sendTelegramMessage({ botToken, chatId, proxyUrl: telegram.proxyUrl }, TEST_TELEGRAM_MESSAGE, fetchFn);
}
