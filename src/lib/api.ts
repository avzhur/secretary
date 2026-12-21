import { CLIENT_ID } from './client';

/** Ошибка API: сообщение и код приходят с сервера и уже на русском. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = 'error',
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Ошибка валидации: поле → сообщение. */
  get fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const issue of this.details as Array<{ path: Array<string | number>; message: string }>) {
      if (issue.path.length > 0) out[String(issue.path[0])] = issue.message;
    }
    return out;
  }
}

export async function parseApiError(response: Response): Promise<ApiError> {
  let message = 'Не удалось связаться с сервером';
  let code = 'error';
  let details: unknown;
  try {
    const data = (await response.json()) as { error?: { message?: string; code?: string; details?: unknown } };
    message = data.error?.message ?? message;
    code = data.error?.code ?? code;
    details = data.error?.details;
  } catch {
    // Ответ не в формате API — оставляем общее сообщение
  }
  return new ApiError(response.status, message, code, details);
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${url}`, {
      method,
      headers: {
        'X-Client-Id': CLIENT_ID,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Сервер недоступен. Запущено ли приложение?');
  }
  if (!response.ok) throw await parseApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Строка запроса без пустых значений; массивы и true передаются как есть, false и null пропускаются. */
export function qs(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    search.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const api = {
  get: <T>(url: string): Promise<T> => request<T>('GET', url),
  post: <T>(url: string, body: unknown = {}): Promise<T> => request<T>('POST', url, body),
  patch: <T>(url: string, body: unknown = {}): Promise<T> => request<T>('PATCH', url, body),
  delete: <T>(url: string, body?: unknown): Promise<T> => request<T>('DELETE', url, body),

  /** Скачивает файл и предлагает сохранить его под именем. */
  async download(url: string, filename: string): Promise<void> {
    const response = await fetch(`/api${url}`, { headers: { 'X-Client-Id': CLIENT_ID } });
    if (!response.ok) throw await parseApiError(response);
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(href);
  },

  /** Отправляет файл как текст (например, календарь .ics). */
  async uploadText(url: string, text: string, type: string): Promise<unknown> {
    const response = await fetch(`/api${url}`, {
      method: 'POST',
      body: text,
      headers: { 'Content-Type': type, 'X-Client-Id': CLIENT_ID },
    });
    if (!response.ok) throw await parseApiError(response);
    return response.json();
  },
};
