import { MONTHS_GENITIVE, WEEKDAYS_SHORT } from '@shared/constants';
import { toLocalDate } from '@shared/recurrence';
import type { DateString, EventItem, Task } from '@shared/types';
import { formatDayMonth, formatLongDate, formatMonthTitle, monthGrid, noon, shiftDays, weekOf } from '@/lib/dates';
import { ru, formatTemplate } from '@/i18n/ru';

export type CalendarView = 'month' | 'fortnight' | 'week' | 'day' | 'agenda';

export const CALENDAR_VIEWS: ReadonlyArray<{ value: CalendarView; label: string }> = [
  { value: 'month', label: ru.calendar.viewMonth },
  { value: 'fortnight', label: ru.calendar.viewFortnight },
  { value: 'week', label: ru.calendar.viewWeek },
  { value: 'day', label: ru.calendar.viewDay },
  { value: 'agenda', label: ru.calendar.viewAgenda },
];

const CALENDAR_VIEW_VALUES: ReadonlySet<string> = new Set(CALENDAR_VIEWS.map((item) => item.value));

/** Checks whether an arbitrary string is a known calendar view. */
export function isCalendarView(value: string | null | undefined): value is CalendarView {
  return value != null && CALENDAR_VIEW_VALUES.has(value);
}

/** URL view wins when valid; otherwise the last saved choice; fallback is month. */
export function resolveCalendarView(param: string | null | undefined, saved: string | null | undefined): CalendarView {
  if (isCalendarView(param)) return param;
  if (isCalendarView(saved)) return saved;
  return 'month';
}

/** Шаг сетки времени: перетаскивание, длительность и выделение округляются до 15 минут. */
export const STEP_MINUTES = 15;
const AGENDA_DAYS = 14;

export interface CalendarRange {
  from: DateString;
  to: DateString;
  /** Дни вида по полудню каждого дня */
  days: Date[];
}

export function viewDays(view: CalendarView, anchor: Date): Date[] {
  switch (view) {
    case 'day':
      return [noon(toLocalDate(anchor))];
    case 'week':
      return weekOf(anchor);
    case 'fortnight':
      return [...weekOf(anchor), ...weekOf(shiftDays(anchor, 7))];
    case 'agenda':
      return Array.from({ length: AGENDA_DAYS }, (_, index) => shiftDays(anchor, index));
    default:
      return monthGrid(anchor);
  }
}

export function viewRange(view: CalendarView, anchor: Date): CalendarRange {
  const days = viewDays(view, anchor);
  return { from: toLocalDate(days[0]), to: toLocalDate(days[days.length - 1]), days };
}

export function periodTitle(view: CalendarView, anchor: Date): string {
  switch (view) {
    case 'day':
      return formatLongDate(anchor);
    case 'agenda':
      return `${formatDayMonth(anchor)} – ${formatDayMonth(shiftDays(anchor, AGENDA_DAYS - 1))}`;
    case 'week':
    case 'fortnight': {
      const days = viewDays(view, anchor);
      const first = days[0];
      const last = days[days.length - 1];
      return first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()
        ? `${first.getDate()}–${last.getDate()} ${MONTHS_GENITIVE[last.getMonth()]}${last.getFullYear() === new Date().getFullYear() ? '' : ` ${last.getFullYear()}`}`
        : `${formatDayMonth(first)} – ${formatDayMonth(last)}`;
    }
    default:
      return formatMonthTitle(anchor);
  }
}

/** Сдвигает опорную дату на один период вперёд или назад. */
export function shiftPeriod(view: CalendarView, anchor: Date, direction: 1 | -1): Date {
  if (view === 'month') {
    const daysInTarget = new Date(anchor.getFullYear(), anchor.getMonth() + direction + 1, 0).getDate();
    return new Date(anchor.getFullYear(), anchor.getMonth() + direction, Math.min(anchor.getDate(), daysInTarget), 12);
  }
  const step = view === 'day' ? 1 : view === 'agenda' ? AGENDA_DAYS : view === 'fortnight' ? 14 : 7;
  return shiftDays(anchor, step * direction);
}

export function weekdayLabel(date: Date): string {
  return WEEKDAYS_SHORT[(date.getDay() + 6) % 7];
}

/** Событие с временем, умещающееся в одни сутки, — блок в сетке; многосуточное и «весь день» — строка сверху. */
export function isGridEvent(event: Pick<EventItem, 'allDay' | 'startAt' | 'endAt'>): boolean {
  if (event.allDay) return false;
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  if (toLocalDate(start) === toLocalDate(end)) return true;
  // Окончание ровно в полночь относится к предыдущему дню
  const midnight = end.getHours() === 0 && end.getMinutes() === 0;
  return midnight && toLocalDate(shiftDays(start, 1)) === toLocalDate(end);
}

/** Охватывает ли событие без времени («весь день» или многосуточное) этот день. */
export function coversDay(event: Pick<EventItem, 'allDay' | 'startAt' | 'endAt'>, day: DateString): boolean {
  const first = event.allDay ? event.startAt : toLocalDate(new Date(event.startAt));
  const last = event.allDay ? event.endAt : toLocalDate(new Date(new Date(event.endAt).getTime() - 1));
  return first <= day && day <= last;
}

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** Округляет до шага: вверх, вниз или к ближайшему. */
export function snap(minutes: number, mode: 'ceil' | 'floor' | 'round' = 'round', step = STEP_MINUTES): number {
  const scaled = minutes / step;
  const value = mode === 'ceil' ? Math.ceil(scaled) : mode === 'floor' ? Math.floor(scaled) : Math.round(scaled);
  return value * step;
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/** Момент на оси суток: день (по полудню) и минуты от полуночи. */
export function atMinutes(day: Date, minutes: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, Math.round(minutes), 0, 0);
}

export interface Lane {
  lane: number;
  /** Сколько дорожек в группе пересекающихся блоков */
  lanes: number;
}

/** Раскладка пересекающихся интервалов по дорожкам: каждый получает свою дорожку и ширину группы. */
export function layoutLanes(items: ReadonlyArray<{ start: number; end: number }>): Lane[] {
  const order = items.map((_item, index) => index).sort((a, b) => items[a].start - items[b].start || items[a].end - items[b].end);
  const laneOf: number[] = new Array(items.length).fill(0);
  const clusterOf: number[] = new Array(items.length).fill(-1);
  let cluster = -1;
  let clusterEnd = -Infinity;
  let laneEnds: number[] = [];

  for (const index of order) {
    const item = items[index];
    if (item.start >= clusterEnd) {
      cluster += 1;
      clusterEnd = -Infinity;
      laneEnds = [];
    }
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    laneOf[index] = lane;
    clusterOf[index] = cluster;
    clusterEnd = Math.max(clusterEnd, item.end);
  }

  const clusterWidth = new Map<number, number>();
  laneOf.forEach((lane, index) => clusterWidth.set(clusterOf[index], Math.max(clusterWidth.get(clusterOf[index]) ?? 0, lane + 1)));
  return items.map((_item, index) => ({ lane: laneOf[index], lanes: clusterWidth.get(clusterOf[index]) ?? 1 }));
}

/** Задачи для календаря: с тайм-блоком — полупрозрачные блоки, со сроком — строки с чекбоксом. */
export function splitTasks(tasks: ReadonlyArray<Task>): { blocks: Task[]; due: Task[] } {
  const blocks: Task[] = [];
  const due: Task[] = [];
  for (const task of tasks) {
    if (task.scheduledStart && task.scheduledEnd) blocks.push(task);
    if (task.dueDate) due.push(task);
  }
  return { blocks, due };
}

/** Дни, на которые что-то запланировано, — для точек в мини-календаре. */
export function markedDays(
  events: ReadonlyArray<EventItem>,
  due: ReadonlyArray<Task>,
  blocks: ReadonlyArray<Task> = [],
): Set<DateString> {
  const marked = new Set<DateString>();
  const span = (start: string, end: string, allDay: boolean) => {
    const first = allDay ? start : toLocalDate(new Date(start));
    const lastDate = allDay ? end : toLocalDate(new Date(new Date(end).getTime() - 1));
    for (let date = noon(first); toLocalDate(date) <= lastDate; date = shiftDays(date, 1)) marked.add(toLocalDate(date));
  };
  for (const event of events) span(event.startAt, event.endAt, event.allDay);
  for (const task of due) if (task.dueDate) marked.add(task.dueDate);
  for (const task of blocks) {
    if (task.scheduledStart) marked.add(toLocalDate(new Date(task.scheduledStart)));
    // A block lasting past midnight is marked on every day it covers
    if (task.scheduledEnd) {
      const end = toLocalDate(new Date(new Date(task.scheduledEnd).getTime() - 1));
      for (let date = noon(toLocalDate(new Date(task.scheduledStart!))); toLocalDate(date) <= end; date = shiftDays(date, 1)) {
        marked.add(toLocalDate(date));
      }
    }
  }
  return marked;
}

/** Заголовок дня в списках: «Сегодня» или «воскресенье, 13 декабря». */
export function agendaDayLabel(date: Date): string {
  return toLocalDate(date) === toLocalDate(new Date()) ? ru.common.today : formatLongDate(date);
}

export function moreLabel(count: number): string {
  return formatTemplate(ru.calendar.more, { count });
}
