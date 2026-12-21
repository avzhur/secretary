import { isSameDay } from 'date-fns';
import { PROJECT_COLOR_HEX } from '@shared/constants';
import { toLocalTime } from '@shared/recurrence';
import type { EventItem } from '@shared/types';
import { formatDayLabel, formatRange, noon } from '@/lib/dates';
import { ru, formatTemplate } from '@/i18n/ru';

/** Цвет события: цвет проекта, а без проекта — индиго для событий и фиолетовый для встреч. */
export function eventColor(
  event: Pick<EventItem, 'kind' | 'projectId'>,
  projectOf: (id: string | null) => { color: string } | undefined,
): string {
  const project = projectOf(event.projectId);
  if (project) return PROJECT_COLOR_HEX[project.color] ?? PROJECT_COLOR_HEX.indigo;
  return event.kind === 'meeting' ? PROJECT_COLOR_HEX.violet : PROJECT_COLOR_HEX.indigo;
}

/** Сколько минут осталось до начала события (отрицательное — оно уже началось). */
export function minutesUntil(iso: string, now: Date = new Date()): number {
  return Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
}

/** «через 25 мин», «через 3 ч» — для встреч в ближайшие сутки; иначе null. */
export function startsInLabel(iso: string, now: Date = new Date()): string | null {
  const minutes = minutesUntil(iso, now);
  if (minutes < 0 || minutes > 24 * 60) return null;
  if (minutes <= 60) return formatTemplate(ru.meetings.inMinutes, { minutes });
  return formatTemplate(ru.meetings.inHours, { hours: Math.round(minutes / 60) });
}

/** Время события: «13 декабря, 15:00–16:30» или «13–15 декабря» для целых дней. */
export function eventTimeLabel(event: Pick<EventItem, 'startAt' | 'endAt' | 'allDay'>): string {
  if (event.allDay) return formatRange(event.startAt, event.endAt);
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  if (isSameDay(start, end)) return `${formatDayLabel(start)}, ${toLocalTime(start)}–${toLocalTime(end)}`;
  return formatRange(event.startAt, event.endAt);
}

/** Момент окончания события (для целого дня — конец суток его последнего дня). */
export function eventEnd(event: Pick<EventItem, 'startAt' | 'endAt' | 'allDay'>): Date {
  if (event.allDay) {
    const end = noon(event.endAt);
    end.setHours(23, 59, 59, 999);
    return end;
  }
  return new Date(event.endAt);
}

/** Момент начала события (для целого дня — начало суток). */
export function eventStart(event: Pick<EventItem, 'startAt' | 'allDay'>): Date {
  if (event.allDay) {
    const start = noon(event.startAt);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  return new Date(event.startAt);
}

/** Событие входит в серию: это сама серия, её повтор или исключение. */
export function inSeries(event: Pick<EventItem, 'rrule' | 'parentId'>): boolean {
  return Boolean(event.rrule || event.parentId);
}

/** Ключ повтора для правки «только это»: серия и исходное начало данного повтора. */
export function occurrenceOf(event: EventItem): { id: string; occurrenceStart: string } {
  return { id: event.parentId ?? event.id, occurrenceStart: event.parentId ? (event.originalStart ?? event.startAt) : event.startAt };
}

/** Идентификатор ряда в таблице: у повтора серии это сама серия. */
export function rowId(event: EventItem): string {
  return event.parentId ?? event.id;
}

/** Сортировка по началу. */
export function byStart(a: Pick<EventItem, 'startAt'>, b: Pick<EventItem, 'startAt'>): number {
  return a.startAt < b.startAt ? -1 : a.startAt > b.startAt ? 1 : 0;
}
