import type { DateString } from '@shared/types';
import { count } from '@shared/utils';
import { daysUntil, formatDayMonth, noon } from '@/lib/dates';
import { ru, formatTemplate } from '@/i18n/ru';

interface Progress {
  total: number;
  done: number;
}

/** «Срок сегодня», «Через 3 дня», «Просрочено на 2 дня». */
export function deadlineLabel(date: DateString | null): string | null {
  if (!date) return null;
  const days = daysUntil(date);
  const duration = count(Math.abs(days), ru.common.day.one, ru.common.day.few, ru.common.day.many);
  if (days === 0) return ru.projects.deadlineToday;
  if (days < 0) return formatTemplate(ru.projects.deadlineOverdue, { duration });
  return formatTemplate(ru.projects.deadlineIn, { duration });
}

/** «13 декабря» или «Без дедлайна». */
export function deadlineText(date: DateString | null): string {
  return date ? formatDayMonth(noon(date)) : ru.projects.noDeadline;
}

/** Доля выполненных задач проекта — 0…1. */
export function projectProgress(stats: Progress): number {
  return stats.total > 0 ? stats.done / stats.total : 0;
}

/** Текст прогресса: «3 из 10». */
export function progressText(stats: Progress): string {
  return formatTemplate(ru.projects.progress, { done: stats.done, total: stats.total });
}
