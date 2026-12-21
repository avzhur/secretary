import { differenceInCalendarDays, endOfWeek, isSameDay, startOfWeek } from 'date-fns';
import { MONTHS_GENITIVE, MONTHS_NOMINATIVE, WEEKDAYS_LONG, WEEKDAYS_SHORT } from '@shared/constants';
import { parseLocalDate, toLocalDate, toLocalTime } from '@shared/recurrence';
import type { DateString, TimeString } from '@shared/types';
import { ru } from '@/i18n/ru';

export { parseLocalDate, toLocalDate, toLocalTime };

/** Неделя начинается с понедельника */
export const WEEK_STARTS_ON = 1;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function isDateOnly(value: string): boolean {
  return DATE_ONLY.test(value);
}

/** Полдень указанной даты: арифметика дней по полудню не сбивается при переводе часов. */
export function noon(value: DateString): Date {
  const date = parseLocalDate(value);
  date.setHours(12, 0, 0, 0);
  return date;
}

/** Сдвигает дату на несколько дней и возвращает полдень нового дня. */
export function shiftDays(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount, 12, 0, 0, 0);
}

/** Сегодняшняя дата в виде ГГГГ-ММ-ДД */
export function today(): DateString {
  return toLocalDate(new Date());
}

export function weekStart(date: Date): Date {
  return startOfWeek(date, { weekStartsOn: WEEK_STARTS_ON });
}

export function weekEnd(date: Date): Date {
  return endOfWeek(date, { weekStartsOn: WEEK_STARTS_ON });
}

/** 0 — понедельник … 6 — воскресенье */
export function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

/** Дни недели для выбора кнопками: значения 1 — понедельник … 7 — воскресенье */
export const DAY_OPTIONS = WEEKDAYS_SHORT.map((label, index) => ({ value: index + 1, label }));

/** Семь дней недели, содержащей дату, с понедельника (по полудню каждого дня). */
export function weekOf(date: Date): Date[] {
  const start = weekStart(date);
  return Array.from({ length: 7 }, (_, index) => shiftDays(start, index));
}

/** Сетка месяца: шесть недель по семь дней, с понедельника. */
export function monthGrid(date: Date): Date[] {
  const start = weekStart(new Date(date.getFullYear(), date.getMonth(), 1, 12));
  return Array.from({ length: 42 }, (_, index) => shiftDays(start, index));
}

/** Разница в календарных днях (b − a). */
export function daysBetween(a: Date, b: Date): number {
  return differenceInCalendarDays(b, a);
}

/** Сколько дней осталось до даты: 0 — сегодня, отрицательное — дата прошла. */
export function daysUntil(value: DateString, now: Date = new Date()): number {
  return differenceInCalendarDays(noon(value), now);
}

/** Округляет момент вверх до шага в минутах: ближайшее будущее «ровное» время. */
export function roundUp(date: Date, stepMinutes: number): Date {
  const rounded = roundToStep(date, stepMinutes);
  if (rounded <= date) rounded.setMinutes(rounded.getMinutes() + stepMinutes);
  return rounded;
}

/** Момент начала дня */
export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

/** «13 декабря» или «13 декабря 2027», если год не текущий */
export function formatDayMonth(date: Date): string {
  const year = date.getFullYear() === new Date().getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}${year}`;
}

/** «воскресенье, 13 декабря» */
export function formatLongDate(date: Date): string {
  const weekday = WEEKDAYS_LONG[weekdayIndex(date)];
  return `${weekday.toLowerCase()}, ${formatDayMonth(date)}`;
}

/** «Сегодня», «Завтра», «Вчера»; в пределах недели — «13 декабря, вс»; дальше — просто дата */
export function formatDayLabel(value: Date | DateString, now: Date = new Date()): string {
  const date = typeof value === 'string' ? noon(value) : value;
  const diff = differenceInCalendarDays(date, now);
  if (diff === 0) return ru.common.today;
  if (diff === 1) return ru.common.tomorrow;
  if (diff === -1) return ru.common.yesterday;
  const label = formatDayMonth(date);
  const weekday = WEEKDAYS_SHORT[weekdayIndex(date)].toLowerCase();
  return Math.abs(diff) < 7 ? `${label}, ${weekday}` : label;
}

/** «15:00»; для события на весь день — «Весь день» */
export function formatTime(value: Date | string): string {
  if (typeof value === 'string' && isDateOnly(value)) return ru.common.allDay;
  return toLocalTime(typeof value === 'string' ? new Date(value) : value);
}

/** «13 декабря, 15:00»; для целого дня — только дата */
export function formatDateTime(value: Date | string): string {
  if (typeof value === 'string' && isDateOnly(value)) return formatDayMonth(noon(value));
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${formatDayMonth(date)}, ${toLocalTime(date)}`;
}

/** Интервал: «13 декабря, 15:00–16:30», «13–15 декабря», «13 декабря, 15:00 – 14 декабря, 16:30». */
export function formatRange(start: string, end: string): string {
  if (isDateOnly(start) && isDateOnly(end)) {
    const from = noon(start);
    const to = noon(end);
    return isSameDay(from, to) ? formatDayMonth(from) : `${formatDayMonth(from)} – ${formatDayMonth(to)}`;
  }
  const from = new Date(start);
  const to = new Date(end);
  if (isSameDay(from, to)) return `${formatDayMonth(from)}, ${toLocalTime(from)}–${toLocalTime(to)}`;
  return `${formatDateTime(from)} – ${formatDateTime(to)}`;
}

/** «Декабрь 2026» */
export function formatMonthTitle(date: Date): string {
  return `${MONTHS_NOMINATIVE[date.getMonth()]} ${date.getFullYear()}`;
}

/** Дата и время в местной зоне → момент времени. */
export function toMoment(date: DateString, time: TimeString): Date {
  const [hours, minutes] = time.split(':').map(Number);
  const moment = parseLocalDate(date);
  moment.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return moment;
}

/** Округляет момент вниз до шага в минутах (например, до 15 минут). */
export function roundToStep(date: Date, stepMinutes: number): Date {
  const rounded = new Date(date);
  rounded.setSeconds(0, 0);
  rounded.setMinutes(Math.floor(rounded.getMinutes() / stepMinutes) * stepMinutes);
  return rounded;
}
