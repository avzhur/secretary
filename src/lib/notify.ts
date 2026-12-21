import { toast } from 'sonner';
import { ru } from '@/i18n/ru';

/** Понятный текст ошибки: сервер присылает сообщения на русском. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return ru.errors.unknown;
}

export function notifyError(error: unknown): void {
  toast.error(errorMessage(error));
}
