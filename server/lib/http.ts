import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import { isValidDateString } from '../../shared/validate';
import type { AppContext } from './context';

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
}

/** 404 с готовым сообщением в нужном роде: notFound('Задача не найдена'). */
export const notFound = (message = 'Объект не найден'): ApiError => new ApiError(404, message, 'not_found');

export const badRequest = (message: string): ApiError => new ApiError(400, message, 'validation');

type HandlerFn = (req: Request, res: Response, ctx: AppContext) => unknown | Promise<unknown>;

/** Обёртка маршрута: результат возвращается как JSON, ошибки уходят в общий обработчик. */
export function h(fn: HandlerFn): RequestHandler {
  return (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res, req.ctx))
      .then((result) => {
        if (!res.headersSent && result !== undefined) res.json(result);
      })
      .catch(next);
  };
}

export function parseWith<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => {
        const path = issue.path.map(String).join('.');
        return path ? `${path}: ${issue.message}` : issue.message;
      })
      .join('; ');
    throw new ApiError(400, message || 'Некорректные данные', 'validation', result.error.issues);
  }
  return result.data;
}

export function queryStr(req: Request, key: string): string | undefined {
  const v = req.query[key];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

export function queryInt(req: Request, key: string): number | undefined {
  const v = queryStr(req, key);
  if (v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Возвращает значение или выбрасывает 404. Кроме null и undefined «не найдено» означает и false —
 * так отвечают функции удаления и восстановления.
 */
export function or404<T>(value: T | null | undefined | false, message = 'Объект не найден'): T {
  if (value === null || value === undefined || value === false) throw notFound(message);
  return value;
}

export function paramId(req: Request, name = 'id'): string {
  const value = req.params[name];
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
    throw badRequest('Некорректный идентификатор');
  }
  return value;
}

export function dateParam(req: Request, key: string): string | undefined {
  const value = queryStr(req, key);
  if (value === undefined) return undefined;
  if (!isValidDateString(value)) throw badRequest(`Параметр ${key} — некорректная дата (ожидается ГГГГ-ММ-ДД)`);
  return value;
}

export function boolParam(req: Request, key: string): boolean | undefined {
  const value = queryStr(req, key);
  if (value === undefined) return undefined;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw badRequest(`Параметр ${key} должен быть true или false`);
}

/** Параметр вида `a,b,c` → массив. */
export function listParam(req: Request, key: string): string[] | undefined {
  const value = queryStr(req, key);
  return value ? value.split(',').map((v) => v.trim()).filter(Boolean) : undefined;
}

/** Целое из строки в границах [min, max]; если строки нет или это не число — fallback. */
export function boundedInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = Math.round(Number(value));
  return value !== undefined && Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}

export function errorHandler(log: { error: (msg: string, err?: unknown) => void }): (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => void {
  return (err, req, res, _next) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
      return;
    }
    // Тело запроса больше лимита или некорректный JSON
    const anyErr = err as { type?: string; status?: number; statusCode?: number; message?: string };
    const status = anyErr?.type === 'entity.too.large' ? 413 : anyErr?.type === 'entity.parse.failed' ? 400 : 500;
    if (status === 500) log.error(`Необработанная ошибка в ${req.method} ${req.originalUrl}`, err);
    const message = status === 500 ? 'Внутренняя ошибка сервера' : 'Некорректный запрос';
    res.status(status).json({ error: { code: 'error', message } });
  };
}
