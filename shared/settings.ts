import type { GeoPlace, ISOString, TimeString } from './types';

export interface LlmSettings {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  systemPrompt: string;
  temperature: number;
}

export interface TelegramSettings {
  enabled: boolean;
  botToken: string;
  chatId: string;
  proxyUrl: string;
  dailyBriefing: boolean;
  briefingTime: TimeString;
  remindEvents: boolean;
  remindTasks: boolean;
}

export interface Settings {
  userName: string;
  city: GeoPlace | null;
  /** Дни недели в ISO: 1 — понедельник … 7 — воскресенье */
  workDays: number[];
  workStart: TimeString;
  workEnd: TimeString;
  /** За сколько минут напоминать по умолчанию */
  defaultReminders: number[];
  onboardingDone: boolean;
  llm: LlmSettings;
  telegram: TelegramSettings;
}

export const DEFAULT_SYSTEM_PROMPT =
  'Ты — личный секретарь пользователя. Помогаешь с расписанием, задачами, встречами и заметками. ' +
  'Отвечай по-русски, кратко и по делу. Даты и время называй естественно: «завтра, 15:00». ' +
  'Любые изменения данных делай только через предоставленные инструменты и после выполнения перечисляй, что сделано. ' +
  'Если не уверен в дате или времени — уточни одним коротким вопросом.';

export const DEFAULT_SETTINGS: Settings = {
  userName: '',
  city: null,
  workDays: [1, 2, 3, 4, 5],
  workStart: '09:00',
  workEnd: '18:00',
  defaultReminders: [10],
  onboardingDone: false,
  llm: {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: '',
    apiKey: '',
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    temperature: 0.4,
  },
  telegram: {
    enabled: false,
    botToken: '',
    chatId: '',
    proxyUrl: '',
    dailyBriefing: false,
    briefingTime: '07:30',
    remindEvents: true,
    remindTasks: true,
  },
};

export const LLM_PRESETS: ReadonlyArray<{ id: string; label: string; baseUrl: string; hint: string }> = [
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', hint: 'Ключ из platform.openai.com' },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', hint: 'Ключ из platform.deepseek.com' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', hint: 'Один ключ для многих моделей' },
  { id: 'zai', label: 'Z.ai (GLM)', baseUrl: 'https://api.z.ai/api/paas/v4', hint: 'Ключ из z.ai; для bigmodel.cn замените адрес на https://open.bigmodel.cn/api/paas/v4' },
  { id: 'qwen', label: 'Alibaba Qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', hint: 'Ключ из Alibaba Cloud Model Studio' },
  { id: 'ollama', label: 'Ollama (локально)', baseUrl: 'http://localhost:11434/v1', hint: 'Без ключа, модели работают на этом компьютере' },
  { id: 'lmstudio', label: 'LM Studio (локально)', baseUrl: 'http://localhost:1234/v1', hint: 'Без ключа, модели работают на этом компьютере' },
  { id: 'custom', label: 'Другой (OpenAI-совместимый)', baseUrl: '', hint: 'Любой сервис с API вида /chat/completions' },
];

/** Настройки в том виде, в каком их можно отдавать в браузер: секреты замаскированы. */
export interface SettingsView extends Omit<Settings, 'llm' | 'telegram'> {
  llm: Omit<LlmSettings, 'apiKey'> & { apiKey: string; hasApiKey: boolean };
  telegram: Omit<TelegramSettings, 'botToken'> & { botToken: string; hasBotToken: boolean };
}

export function maskSecret(value: string): string {
  if (!value) return '';
  return value.length <= 6 ? '••••••' : `${value.slice(0, 3)}••••••${value.slice(-3)}`;
}

export function sanitizeSettings(settings: Settings): SettingsView {
  const { apiKey, ...llm } = settings.llm;
  const { botToken, ...telegram } = settings.telegram;
  return {
    ...settings,
    llm: { ...llm, apiKey: maskSecret(apiKey), hasApiKey: apiKey.length > 0 },
    telegram: { ...telegram, botToken: maskSecret(botToken), hasBotToken: botToken.length > 0 },
  };
}

export function nowIso(): ISOString {
  return new Date().toISOString();
}
