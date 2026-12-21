import { addDays, parse, roundToNearestMinutes, startOfDay } from 'date-fns';
import type { DB } from '../db';
import { tx } from '../db';
import { badRequest } from '../lib/http';
import { listEvents } from './events';
import { isoWeekday } from './habits';
import { getSettings } from './settings';
import { listTasks, updateTask } from './tasks';
import { formatMinutes } from '../../shared/utils';
import { toLocalDate } from '../../shared/recurrence';
import type { AutoPlanResult, DateString, PlannedBlock, Priority, Task, TimeString } from '../../shared/types';

export type Interval = { start: Date; end: Date };

export interface PlanCandidate {
  id: string;
  title: string;
  priority: Priority;
  dueDate: DateString | null;
  /** Оценка в минутах */
  minutes: number | null;
}

export interface PlanInput {
  from: DateString;
  to: DateString;
  now: Date;
  /** Дни недели в ISO: 1 — понедельник … 7 — воскресенье */
  workDays: number[];
  workStart: TimeString;
  workEnd: TimeString;
  /** Занятые интервалы: встречи и уже расставленные тайм-блоки */
  busy: Interval[];
  /** Дни, занятые целиком событиями на весь день */
  daysOff: Set<DateString>;
  candidates: PlanCandidate[];
}

const STEP_MINUTES = 15;
const DEFAULT_ESTIMATE_MINUTES = 30;
/** Пауза между соседними блоками, чтобы задачи не слипались. */
const GAP_MINUTES = 10;
const MAX_PLAN_DAYS = 62;

const minutes = (interval: Interval): number => Math.round((interval.end.getTime() - interval.start.getTime()) / 60000);

const atTime = (day: Date, time: TimeString): Date =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(time.slice(0, 2)), Number(time.slice(3, 5)));

/** Промежутки свободного времени внутри work после вычета занятых интервалов; не раньше notBefore. */
export function freeSlots(work: Interval, busy: Interval[], notBefore: Date): Interval[] {
  const start = work.start < notBefore ? notBefore : work.start;
  if (work.end <= start) return [];
  const clipped = busy
    .map((b) => ({ start: b.start < start ? start : b.start, end: b.end > work.end ? work.end : b.end }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const slots: Interval[] = [];
  let cursor = start;
  for (const block of clipped) {
    if (block.start > cursor) slots.push({ start: cursor, end: block.start });
    if (block.end > cursor) cursor = block.end;
  }
  if (cursor < work.end) slots.push({ start: cursor, end: work.end });
  return slots.filter((slot) => minutes(slot) >= STEP_MINUTES);
}

/** Начало промежутка, выровненное вверх на шаг 15 минут; null, если после выравнивания места нет. */
function alignStart(slot: Interval): Date | null {
  const aligned = roundToNearestMinutes(slot.start, { nearestTo: STEP_MINUTES, roundingMethod: 'ceil' });
  return aligned < slot.end ? aligned : null;
}

type PlanDay = { date: DateString; off: boolean; slots: Interval[]; capacity: number };

function buildDays(input: PlanInput): PlanDay[] {
  const first = parse(input.from, 'yyyy-MM-dd', new Date());
  const today = startOfDay(input.now);
  const notBeforeToday = alignStart({ start: input.now, end: addDays(input.now, 1) }) ?? input.now;
  const days: PlanDay[] = [];
  for (let cursor = first; cursor <= parse(input.to, 'yyyy-MM-dd', new Date()); cursor = addDays(cursor, 1)) {
    const date = toLocalDate(cursor);
    // Выходной или день, занятый событием на весь день, не участвует в расстановке
    if (!input.workDays.includes(isoWeekday(cursor)) || input.daysOff.has(date)) {
      days.push({ date, off: true, slots: [], capacity: 0 });
      continue;
    }
    const work = { start: atTime(cursor, input.workStart), end: atTime(cursor, input.workEnd) };
    const floor = cursor.getTime() === today.getTime() ? notBeforeToday : work.start;
    const slots = freeSlots(work, input.busy, floor);
    days.push({ date, off: false, slots, capacity: slots.reduce((sum, slot) => sum + minutes(slot), 0) });
  }
  return days;
}

function explain(task: PlanCandidate, needed: number, widest: number, limit: DateString, input: PlanInput): string {
  const bounded = task.dueDate !== null && task.dueDate >= input.from;
  if (widest === 0) return bounded ? `Нет свободного времени до срока ${limit}` : `Нет свободного времени до ${input.to}`;
  const size = `нужно ${formatMinutes(needed)}, самый большой свободный промежуток — ${formatMinutes(widest)}`;
  return bounded ? `Не помещается до срока: ${size}` : `Не помещается до ${input.to}: ${size}`;
}

/**
 * Расставляет задачи по ближайшим свободным слотам. Сначала идут задачи с более ранним сроком,
 * при равном сроке — с более высоким приоритетом. Задача ставится не позже своего срока;
 * если до срока места нет — попадает в unplaced с причиной.
 */
export function planTasks(input: PlanInput): AutoPlanResult {
  const days = buildDays(input);
  // Свободное время показываем таким, каким оно было до расстановки
  const initial = days.map((day) => ({ date: day.date, freeMinutes: day.capacity, dayOff: day.off }));
  const dueKey = (task: PlanCandidate): string => task.dueDate ?? '9999-12-31';
  const sorted = [...input.candidates].sort((a, b) => dueKey(a).localeCompare(dueKey(b)) || b.priority - a.priority);
  const placed: PlannedBlock[] = [];
  const unplaced: AutoPlanResult['unplaced'] = [];

  for (const task of sorted) {
    const needed = Math.max(STEP_MINUTES, Math.ceil((task.minutes ?? DEFAULT_ESTIMATE_MINUTES) / STEP_MINUTES) * STEP_MINUTES);
    // Просроченная задача ставится как можно скорее, то есть в любой день периода
    const limit = task.dueDate !== null && task.dueDate >= input.from && task.dueDate < input.to ? task.dueDate : input.to;
    let target: { day: PlanDay; start: Date } | null = null;
    let widest = 0;
    for (const day of days) {
      if (day.date > limit) break;
      if (day.off) continue;
      for (const slot of day.slots) {
        widest = Math.max(widest, minutes(slot));
        const start = alignStart(slot);
        if (start && start.getTime() + needed * 60000 <= slot.end.getTime()) {
          target = { day, start };
          break;
        }
      }
      if (target) break;
    }

    if (!target) {
      unplaced.push({ taskId: task.id, title: task.title, reason: explain(task, needed, widest, limit, input) });
      continue;
    }
    const { day, start } = target;
    const end = new Date(start.getTime() + needed * 60000);
    const slot = day.slots.find((s) => s.start <= start && s.end >= end);
    if (slot) {
      // Занятая часть промежутка вместе с паузой уходит из свободного времени
      slot.start = new Date(Math.min(slot.end.getTime(), end.getTime() + GAP_MINUTES * 60000));
      if (minutes(slot) < STEP_MINUTES) day.slots.splice(day.slots.indexOf(slot), 1);
    }
    day.capacity = Math.max(0, day.capacity - needed - GAP_MINUTES);
    placed.push({
      taskId: task.id,
      title: task.title,
      start: start.toISOString(),
      end: end.toISOString(),
      dueDate: task.dueDate,
      priority: task.priority,
      estimateMinutes: needed,
    });
  }

  return { placed, unplaced, days: initial };
}

/** Собирает занятость и кандидатов из базы и расставляет задачи на период. */
export function autoPlan(db: DB, from: DateString, to: DateString, now: Date = new Date()): AutoPlanResult {
  if (from > to) throw badRequest('Дата начала позже даты конца');
  if (parse(to, 'yyyy-MM-dd', new Date()).getTime() - parse(from, 'yyyy-MM-dd', new Date()).getTime() > MAX_PLAN_DAYS * 86400000) {
    throw badRequest(`Период авторасписания — не больше ${MAX_PLAN_DAYS} дней`);
  }
  const settings = getSettings(db);
  const busy: Interval[] = [];
  const daysOff = new Set<DateString>();
  for (const event of listEvents(db, { from, to })) {
    if (!event.allDay) {
      busy.push({ start: new Date(event.startAt), end: new Date(event.endAt) });
      continue;
    }
    const firstDay = parse(event.startAt < from ? from : event.startAt, 'yyyy-MM-dd', new Date());
    const lastDay = parse(event.endAt < to ? event.endAt : to, 'yyyy-MM-dd', new Date());
    for (let cursor = firstDay; cursor <= lastDay; cursor = addDays(cursor, 1)) daysOff.add(toLocalDate(cursor));
  }
  // Уже расставленные тайм-блоки, включая повторы повторяющихся задач, — тоже занятое время
  for (const task of listTasks(db, { from, to, includeSubtasks: true })) {
    if (task.scheduledStart && task.scheduledEnd) {
      busy.push({ start: new Date(task.scheduledStart), end: new Date(task.scheduledEnd) });
    }
  }
  // Кандидаты — задачи без тайм-блока: не повторяющиеся и уже разобранные (не из входящих)
  const candidates: PlanCandidate[] = listTasks(db, { includeSubtasks: true })
    .filter((task) => !task.scheduledStart && !task.rrule && !task.inbox)
    .map((task) => ({
      id: task.id,
      title: task.title,
      priority: task.priority,
      dueDate: task.dueDate,
      minutes: task.estimateMinutes,
    }));
  return planTasks({
    from,
    to,
    now,
    workDays: settings.workDays,
    workStart: settings.workStart,
    workEnd: settings.workEnd,
    busy,
    daysOff,
    candidates,
  });
}

/** Применяет авторасписание: сохраняет тайм-блоки задач. */
export function applyAutoPlan(db: DB, items: Array<{ taskId: string; start: string; end: string }>): Task[] {
  return tx(db, () =>
    items.map((item) => {
      const start = new Date(item.start).getTime();
      const end = new Date(item.end).getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        throw badRequest('Некорректный интервал тайм-блока');
      }
      const task = updateTask(db, item.taskId, { scheduledStart: item.start, scheduledEnd: item.end });
      if (!task) throw badRequest('Задача из авторасписания не найдена');
      return task;
    }),
  );
}
