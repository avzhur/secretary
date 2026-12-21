import { format } from 'date-fns';
import type { DB } from '../db';
import { listEvents } from './events';
import { isoWeekday, listHabits } from './habits';
import { listNotes } from './notes';
import { listTasks } from './tasks';
import { count } from '../../shared/utils';
import type { DateString, HabitWithChecks, Task, TodayPayload } from '../../shared/types';

/** Попадает ли момент времени (UTC) на локальную дату. */
export function isOnDate(iso: string | null | undefined, date: DateString): boolean {
  if (!iso) return false;
  const [y, m, d] = date.split('-').map(Number);
  const local = new Date(iso);
  return local.getFullYear() === y && local.getMonth() + 1 === m && local.getDate() === d;
}

/** Привычки, запланированные на дату по их дням недели. */
export function habitsForDate(habits: HabitWithChecks[], date: DateString): HabitWithChecks[] {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = isoWeekday(new Date(y, m - 1, d, 12));
  return habits.filter((h) => h.weekDays.includes(weekday));
}

const lowerFirst = (value: string): string => value.charAt(0).toLowerCase() + value.slice(1);

/** Короткая повестка дня из 3–5 строк — для экрана «Сегодня» и утреннего брифинга. */
export function buildBriefing(payload: TodayPayload): string[] {
  const { events, tasks, overdue, habits } = payload;
  const meetings = events.filter((e) => e.kind === 'meeting');
  const lines: string[] = [];

  if (meetings.length === 0) lines.push('Сегодня встреч нет — время для своих задач.');
  else if (meetings.length === 1) {
    const [meeting] = meetings;
    lines.push(
      meeting.allDay
        ? `Сегодня весь день: ${lowerFirst(meeting.title)}.`
        : `Встреча дня: ${lowerFirst(meeting.title)} в ${format(new Date(meeting.startAt), 'HH:mm')}.`,
    );
  } else {
    lines.push(`Сегодня ${count(meetings.length, 'встреча', 'встречи', 'встреч')}.`);
  }

  lines.push(
    tasks.length === 0
      ? 'На сегодня задач не запланировано.'
      : `На сегодня ${count(tasks.length, 'задача', 'задачи', 'задач')}.`,
  );

  if (overdue.length > 0) lines.push(`Просрочено: ${count(overdue.length, 'задача', 'задачи', 'задач')}.`);

  if (habits.length > 0) {
    const checked = habits.filter((h) => h.checks.includes(payload.date)).length;
    if (checked < habits.length) lines.push(`Привычки: отмечено ${checked} из ${habits.length}.`);
  }

  if (payload.inboxCount >= 5) {
    lines.push(`Во входящих ${count(payload.inboxCount, 'запись', 'записи', 'записей')} — пора разобрать.`);
  }
  return lines.slice(0, 5);
}

/** Сортировка задач дня: сначала со временем, по возрастанию. */
function byTime(a: Task, b: Task): number {
  const key = (t: Task): number => {
    const value = t.scheduledStart
      ? new Date(t.scheduledStart).getTime()
      : t.dueTime && t.dueDate
        ? new Date(`${t.dueDate}T${t.dueTime}`).getTime()
        : Number.MAX_SAFE_INTEGER;
    return Number.isNaN(value) ? Number.MAX_SAFE_INTEGER : value;
  };
  return key(a) - key(b);
}

/** Данные для экрана «Сегодня» и утреннего брифинга. */
export function todayPayload(db: DB, date: DateString): TodayPayload {
  const isOverdue = (t: Task): boolean => t.dueDate !== null && t.dueDate < date;
  const active = listTasks(db, { statuses: ['todo', 'doing'] });
  const overdue = active.filter(isOverdue);
  return {
    date,
    events: listEvents(db, { from: date, to: date }),
    tasks: active
      .filter((t) => !isOverdue(t) && (t.dueDate === date || isOnDate(t.scheduledStart, date)))
      .sort(byTime),
    overdue,
    pinnedNotes: listNotes(db, { pinned: true }),
    habits: habitsForDate(listHabits(db), date),
    inboxCount: active.filter((t) => t.inbox).length + listNotes(db, { inbox: true }).length,
  };
}
