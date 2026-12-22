import { addDays, endOfDay, parse, startOfDay } from 'date-fns';
import type { SQLInputValue } from 'node:sqlite';
import type { DB } from '../db';
import { badRequest } from '../lib/http';
import { expandRecurrence, parseRRule, toLocalDate, toRRule } from '../../shared/recurrence';
import type { RecurrenceRule } from '../../shared/recurrence';
import type { TaskCreateInput, TaskUpdateInput } from '../../shared/schemas';
import type { DateString, Priority, Tag, Task, TaskStatus, TimeString } from '../../shared/types';
import { uid } from '../../shared/utils';
import { escapeLike, likeClause } from './search';
import { assertProject } from './projects';
import { loadTags, syncTags } from './tags';

export type TaskRow = {
  id: string;
  title: string;
  description: string;
  project_id: string | null;
  status: TaskStatus;
  priority: number;
  due_date: DateString | null;
  due_time: TimeString | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  estimate_minutes: number | null;
  parent_id: string | null;
  rrule: string | null;
  inbox: number;
  completed_at: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  series_date: string | null;
  is_exception: number;
}

const COLS = [
  'id',
  'title',
  'description',
  'project_id',
  'status',
  'priority',
  'due_date',
  'due_time',
  'scheduled_start',
  'scheduled_end',
  'estimate_minutes',
  'parent_id',
  'rrule',
  'inbox',
  'completed_at',
  'position',
  'created_at',
  'updated_at',
  'deleted_at',
  'series_date',
  'is_exception',
];
const ROW_COLUMNS = COLS.map((c) => `t.${c}`).join(', ');
const P = COLS.map(() => '?').join(', ');

/** Подзадачи не попадают в общие списки; выполненные повторы повторяющихся задач — попадают. */
const NOT_SUBTASK =
  '(t.parent_id IS NULL OR t.parent_id IN (SELECT id FROM tasks m WHERE m.rrule IS NOT NULL))';

const CLOSING: TaskStatus[] = ['done', 'cancelled'];
const isClosing = (status: TaskStatus): boolean => CLOSING.includes(status);

/** Готовая строка задачи с тегами — используется роутерами. */
export interface TaskWithTags {
  task: Task;
  tags: Tag[];
}

function withTags(task: Task): TaskWithTags {
  return { task, tags: task.tags };
}

export function loadTask(db: DB, id: string): TaskWithTags | null {
  const task = getTask(db, id);
  return task ? withTags(task) : null;
}

/** Не больше 200 задач — для плоских списков и инструментов ассистента. */
export function listTasksWithTags(db: DB, filter: TaskFilter = {}): TaskWithTags[] {
  return listTasks(db, filter).slice(0, 200).map(withTags);
}

export function loadTasksForTagFilter(db: DB, filter: TaskFilter): TaskWithTags[] {
  return listTasks(db, filter).map(withTags);
}

export function toTask(row: TaskRow, tags: Tag[], occurrenceDate: DateString | null = null): Task {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    projectId: row.project_id,
    status: row.status,
    priority: row.priority as Priority,
    dueDate: row.due_date,
    dueTime: row.due_time,
    scheduledStart: row.scheduled_start,
    scheduledEnd: row.scheduled_end,
    estimateMinutes: row.estimate_minutes,
    parentId: row.parent_id,
    rrule: row.rrule,
    inbox: Boolean(row.inbox),
    completedAt: row.completed_at,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    tags,
    occurrenceDate,
    repeatStartDate: row.rrule ? row.due_date : null,
  };
}

export function getTaskRow(db: DB, id: string): TaskRow | undefined {
  return db.prepare(`SELECT ${ROW_COLUMNS} FROM tasks t WHERE t.id = ?`).get(id) as TaskRow | undefined;
}

type Occurrence = {
  date: DateString;
  at: Date;
}

/** Даты повторов серии, которые уже заняты: выполненные повторы, изменённые отдельные повторы
 *  и удалённые отдельные повторы (надгробия is_exception = 1). */
function takenOccurrences(db: DB, masterId: string): Set<string> {
  const rows = db
    .prepare(
      'SELECT COALESCE(series_date, due_date) AS date FROM tasks WHERE parent_id = ? AND (deleted_at IS NULL OR is_exception = 1)',
    )
    .all(masterId) as Array<{ date: string | null }>;
  return new Set(rows.map((r) => r.date).filter((d): d is string => Boolean(d)));
}

function pendingOccurrences(
  rule: RecurrenceRule,
  startDate: DateString | null,
  time: TimeString | null,
  taken: Set<string>,
  from: Date,
  to: Date,
): Occurrence[] {
  if (!startDate) return [];
  const out: Occurrence[] = [];
  for (const at of expandRecurrence(rule, { date: startDate, time }, from, to)) {
    const date = toLocalDate(at);
    if (!taken.has(date)) out.push({ date, at });
  }
  return out;
}

/**
 * Ближайший непройденный повтор: сегодня или позже. Пропущенные повторы не копятся;
 * если серия уже закончилась — самый ранний непройденный повтор за последние 60 дней.
 */
function nextOccurrence(db: DB, row: TaskRow, today: Date): Occurrence | null {
  const rule = parseRRule(row.rrule);
  if (!rule || isClosing(row.status)) return null;
  const taken = takenOccurrences(db, row.id);
  const upcoming = pendingOccurrences(
    rule,
    row.due_date,
    row.due_time,
    taken,
    startOfDay(today),
    endOfDay(addDays(today, 366)),
  );
  if (upcoming.length > 0) return upcoming[0];
  return (
    pendingOccurrences(rule, row.due_date, row.due_time, taken, startOfDay(addDays(today, -60)), endOfDay(today))[0] ??
    null
  );
}

/** Копия повторяющейся задачи на конкретный повтор: срок и тайм-блок сдвигаются на его дату. */
function occurrenceTask(row: TaskRow, tags: Tag[], occ: Occurrence): Task {
  let scheduledStart: string | null = null;
  let scheduledEnd: string | null = null;
  if (row.scheduled_start) {
    const masterStart = new Date(row.scheduled_start);
    const duration = row.scheduled_end ? new Date(row.scheduled_end).getTime() - masterStart.getTime() : 0;
    const start = new Date(
      occ.at.getFullYear(),
      occ.at.getMonth(),
      occ.at.getDate(),
      masterStart.getHours(),
      masterStart.getMinutes(),
    );
    scheduledStart = start.toISOString();
    scheduledEnd = new Date(start.getTime() + duration).toISOString();
  }
  return {
    ...toTask(
      { ...row, due_date: occ.date, scheduled_start: scheduledStart, scheduled_end: scheduledEnd },
      tags,
      occ.date,
    ),
    repeatStartDate: row.due_date,
  };
}

function tagsFor(db: DB, ids: string[]): Map<string, Tag[]> {
  return loadTags(db, 'task_tags', ids);
}

export function getTask(db: DB, id: string): Task | null {
  const row = getTaskRow(db, id);
  if (!row || row.deleted_at) return null;
  const tags = tagsFor(db, [id]).get(id) ?? [];
  const next = row.rrule ? nextOccurrence(db, row, new Date()) : null;
  return next ? occurrenceTask(row, tags, next) : toTask(row, tags);
}

function normalizeDue(
  dueDate: DateString | null,
  dueTime: TimeString | null,
): [DateString | null, TimeString | null] {
  let date = dueDate;
  let time = dueTime;
  if (time && !date) date = toLocalDate(new Date());
  if (!date) time = null;
  return [date, time];
}

function normalizeSchedule(
  start: string | null,
  end: string | null,
  estimate: number | null,
): [string | null, string | null] {
  if (!start) return [null, null];
  const s = new Date(start);
  if (Number.isNaN(s.getTime())) return [null, null];
  const fallback = new Date(s.getTime() + (estimate ?? 30) * 60000);
  const e = end ? new Date(end) : fallback;
  return [s.toISOString(), (e > s ? e : fallback).toISOString()];
}

/** Проверяет правило повтора и приводит его к канонической записи. */
export function normalizeRrule(value: string | null | undefined, startDate: string | null): string | null {
  if (!value) return null;
  const rule = parseRRule(value);
  if (!rule) throw badRequest('Не удалось разобрать правило повторения');
  if (!startDate) throw badRequest('Для повторяющейся задачи нужна дата первого повтора');
  return toRRule(rule);
}

/** Позиция новой задачи или задачи со сменой статуса: в общем конце списка, а не внутри статуса —
 *  так порядок одинаков во всех выборках, включая подзадачи и списки с несколькими статусами. */
function nextPosition(db: DB): number {
  const row = db.prepare('SELECT COALESCE(MAX(position), 0) + 10 AS p FROM tasks').get() as {
    p: number;
  };
  return row.p;
}

function assertParentAllowed(db: DB, parentId: string, ownId: string | null): void {
  if (parentId === ownId) throw badRequest('Задача не может быть подзадачей самой себя');
  const parent = getTaskRow(db, parentId);
  if (!parent || parent.deleted_at) throw badRequest('Родительская задача не найдена');
  if (parent.rrule) throw badRequest('У повторяющейся задачи не может быть подзадач');
  if (parent.parent_id) throw badRequest('Подзадачи могут быть только одного уровня');
}

export function createTask(db: DB, input: TaskCreateInput): Task {
  assertProject(db, input.projectId);
  if (input.parentId) assertParentAllowed(db, input.parentId, null);
  const now = new Date().toISOString();
  const id = uid();
  const status = input.status ?? 'todo';
  const [dueDate, dueTime] = normalizeDue(input.dueDate ?? null, input.dueTime ?? null);
  const [scheduledStart, scheduledEnd] = normalizeSchedule(
    input.scheduledStart ?? null,
    input.scheduledEnd ?? null,
    input.estimateMinutes ?? null,
  );
  const inbox = input.inbox ?? Boolean(!input.projectId && !dueDate && !scheduledStart && !input.parentId);
  const rrule = normalizeRrule(input.rrule ?? null, dueDate);
  db.prepare(`INSERT INTO tasks (${COLS.join(', ')}) VALUES (${P})`).run(
    id,
    input.title,
    input.description ?? '',
    input.projectId ?? null,
    status,
    input.priority ?? 0,
    dueDate,
    dueTime,
    scheduledStart,
    scheduledEnd,
    input.estimateMinutes ?? null,
    input.parentId ?? null,
    rrule,
    inbox ? 1 : 0,
    isClosing(status) ? now : null,
    nextPosition(db),
    now,
    now,
    null,
    null,
    0,
  );
  if (input.tags) syncTags(db, 'task_tags', id, input.tags);
  return getTask(db, id)!;
}

export function updateTask(db: DB, id: string, patch: TaskUpdateInput): Task | null {
  const row = getTaskRow(db, id);
  if (!row || row.deleted_at) return null;
  assertProject(db, patch.projectId);
  // Правка только одного повтора серии: создаётся или обновляется задача-исключение.
  if (row.rrule && patch.occurrenceDate && patch.scope !== 'all') {
    return updateTaskOccurrence(db, row, patch.occurrenceDate, patch);
  }
  const parentId = patch.parentId !== undefined ? patch.parentId : row.parent_id;
  // Исключение серии уже привязано к повторяющейся задаче-родителю — это не обычная подзадача.
  if (parentId && !(row.is_exception && patch.parentId === undefined)) assertParentAllowed(db, parentId, id);

  const now = new Date().toISOString();
  const status = patch.status ?? row.status;
  const [dueDate, dueTime] = normalizeDue(
    patch.dueDate !== undefined ? patch.dueDate : row.due_date,
    patch.dueTime !== undefined ? patch.dueTime : row.due_time,
  );
  const estimate = patch.estimateMinutes !== undefined ? patch.estimateMinutes : row.estimate_minutes;
  const [scheduledStart, scheduledEnd] =
    patch.scheduledStart !== undefined || patch.scheduledEnd !== undefined
      ? normalizeSchedule(
          patch.scheduledStart !== undefined ? patch.scheduledStart : row.scheduled_start,
          patch.scheduledEnd !== undefined ? patch.scheduledEnd : row.scheduled_end,
          estimate,
        )
      : [row.scheduled_start, row.scheduled_end];
  const rrule = patch.rrule !== undefined ? normalizeRrule(patch.rrule, dueDate) : row.rrule;
  // An explicit change of the series start date overrides previously deleted occurrences on/after it
  if (row.rrule && rrule && patch.dueDate !== undefined) {
    db.prepare(
      `DELETE FROM tasks
        WHERE parent_id = ? AND is_exception = 1 AND deleted_at IS NOT NULL
          AND COALESCE(series_date, due_date) >= ?`,
    ).run(id, dueDate ?? '');
  }
  let inbox = patch.inbox ?? Boolean(row.inbox);
  if (patch.inbox === undefined && (patch.projectId || (patch.dueDate && dueDate) || scheduledStart)) {
    inbox = false;
  }
  const completedAt = isClosing(status) ? row.completed_at ?? now : null;

  db.prepare(
    `UPDATE tasks SET title = ?, description = ?, project_id = ?, status = ?, priority = ?, due_date = ?, due_time = ?,
       scheduled_start = ?, scheduled_end = ?, estimate_minutes = ?, parent_id = ?, rrule = ?, inbox = ?,
       completed_at = ?, position = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    patch.title ?? row.title,
    patch.description ?? row.description,
    patch.projectId !== undefined ? patch.projectId : row.project_id,
    status,
    patch.priority ?? row.priority,
    dueDate,
    dueTime,
    scheduledStart,
    scheduledEnd,
    estimate,
    parentId,
    rrule,
    inbox ? 1 : 0,
    completedAt,
    status !== row.status ? nextPosition(db) : row.position,
    now,
    id,
  );
  if (patch.tags) syncTags(db, 'task_tags', id, patch.tags);
  return getTask(db, id);
}

/** Задача-исключение для одного повтора серии: если её ещё нет, копирует серию на дату повтора. */
function updateTaskOccurrence(
  db: DB,
  master: TaskRow,
  occurrenceDate: DateString,
  patch: TaskUpdateInput,
): Task | null {
  const existing = db
    .prepare(
      `SELECT ${ROW_COLUMNS} FROM tasks t
       WHERE t.parent_id = ? AND COALESCE(t.series_date, t.due_date) = ? AND t.is_exception = 1 AND t.deleted_at IS NULL`,
    )
    .get(master.id, occurrenceDate) as TaskRow | undefined;

  let exceptionId = existing?.id;
  if (!exceptionId) {
    const now = new Date().toISOString();
    const virtual = occurrenceTask(master, [], {
      date: occurrenceDate,
      at: parse(occurrenceDate, 'yyyy-MM-dd', new Date()),
    });
    exceptionId = uid();
    db.prepare(`INSERT INTO tasks (${COLS.join(', ')}) VALUES (${P})`).run(
      exceptionId,
      master.title,
      master.description,
      master.project_id,
      master.status,
      master.priority,
      occurrenceDate,
      master.due_time,
      virtual.scheduledStart,
      virtual.scheduledEnd,
      master.estimate_minutes,
      master.id,
      null,
      master.inbox ? 1 : 0,
      master.completed_at,
      nextPosition(db),
      now,
      now,
      null,
      occurrenceDate,
      1,
    );
    db.prepare(
      'INSERT OR IGNORE INTO task_tags (task_id, tag_id) SELECT ?, tag_id FROM task_tags WHERE task_id = ?',
    ).run(exceptionId, master.id);
  }

  // Исключение никогда не становится собственной серией и не меняет родителя.
  const { occurrenceDate: _occurrenceDate, scope: _scope, rrule: _rrule, parentId: _parentId, ...rest } = patch;
  return updateTask(db, exceptionId, rest);
}

export type TaskFilter = {
  /** По умолчанию — активные задачи: todo и doing. */
  statuses?: TaskStatus[];
  projectId?: string;
  tag?: string;
  inbox?: boolean;
  /** Диапазон по локальным датам включительно. С ним повторяющиеся задачи разворачиваются по повторам. */
  from?: DateString;
  to?: DateString;
  search?: string;
  /** Показывать и подзадачи. */
  includeSubtasks?: boolean;
}

/**
 * Задачи по фильтру. В обычном режиме повторяющаяся задача возвращается один раз —
 * на ближайший непройденный повтор (occurrenceDate). В режиме диапазона — по одной на каждый повтор.
 */
export function listTasks(db: DB, filter: TaskFilter = {}): Task[] {
  const statuses = filter.statuses ?? ['todo', 'doing'];
  if (statuses.length === 0) return [];
  const where: string[] = ['t.deleted_at IS NULL'];
  const args: SQLInputValue[] = [];
  if (!filter.includeSubtasks) where.push(NOT_SUBTASK);
  where.push(`t.status IN (${statuses.map(() => '?').join(',')})`);
  args.push(...statuses);
  if (filter.projectId) {
    where.push('t.project_id = ?');
    args.push(filter.projectId);
  }
  if (filter.tag) {
    where.push(
      't.id IN (SELECT tt.task_id FROM task_tags tt JOIN tags g ON g.id = tt.tag_id WHERE fold(g.name) = fold(?))',
    );
    args.push(filter.tag.replace(/^#/, ''));
  }
  if (filter.inbox !== undefined) {
    where.push('t.inbox = ?');
    args.push(filter.inbox ? 1 : 0);
  }
  if (filter.search) {
    const like = `%${escapeLike(filter.search)}%`;
    where.push(`(${likeClause('t.title')} OR ${likeClause('t.description')})`);
    args.push(like, like);
  }
  const rangeMode = Boolean(filter.from && filter.to);
  if (rangeMode) {
    const fromStart = startOfDay(parse(filter.from!, 'yyyy-MM-dd', new Date())).toISOString();
    const toEnd = endOfDay(parse(filter.to!, 'yyyy-MM-dd', new Date())).toISOString();
    where.push(
      `(t.rrule IS NOT NULL OR
        (t.due_date IS NOT NULL AND t.due_date >= ? AND t.due_date <= ?) OR
        (t.scheduled_start IS NOT NULL AND t.scheduled_start < ? AND COALESCE(t.scheduled_end, t.scheduled_start) > ?))`,
    );
    args.push(filter.from!, filter.to!, toEnd, fromStart);
  }
  const rows = db
    .prepare(`SELECT ${ROW_COLUMNS} FROM tasks t WHERE ${where.join(' AND ')} ORDER BY t.position, t.created_at`)
    .all(...args) as TaskRow[];
  const tagMap = tagsFor(db, rows.map((r) => r.id));
  const result: Task[] = [];
  for (const row of rows) {
    const tags = tagMap.get(row.id) ?? [];
    const rule = row.rrule ? parseRRule(row.rrule) : null;
    if (!rule) {
      result.push(toTask(row, tags));
      continue;
    }
    if (isClosing(row.status)) continue;
    const taken = takenOccurrences(db, row.id);
    if (rangeMode) {
      const occurrences = pendingOccurrences(
        rule,
        row.due_date,
        row.due_time,
        taken,
        startOfDay(parse(filter.from!, 'yyyy-MM-dd', new Date())),
        endOfDay(parse(filter.to!, 'yyyy-MM-dd', new Date())),
      );
      for (const occ of occurrences) result.push(occurrenceTask(row, tags, occ));
    } else {
      const next = nextOccurrence(db, row, new Date());
      if (next) result.push(occurrenceTask(row, tags, next));
    }
  }
  return result;
}

/** Подзадачи задачи (включая выполненные). */
export function listSubtasks(db: DB, parentId: string): Task[] {
  const rows = db
    .prepare(
      `SELECT ${ROW_COLUMNS} FROM tasks t WHERE t.parent_id = ? AND t.deleted_at IS NULL ORDER BY t.position, t.created_at`,
    )
    .all(parentId) as TaskRow[];
  const tagMap = tagsFor(db, rows.map((r) => r.id));
  return rows.map((row) => toTask(row, tagMap.get(row.id) ?? []));
}

/** Отмечает задачу выполненной. Для повторяющейся нужно передать occurrenceDate — выполнится только этот повтор. */
export function completeTask(db: DB, id: string, occurrenceDate?: DateString): Task | null {
  const row = getTaskRow(db, id);
  if (!row || row.deleted_at) return null;
  const now = new Date().toISOString();
  if (row.rrule && occurrenceDate) {
    const exception = db
      .prepare(
        "SELECT id FROM tasks WHERE parent_id = ? AND COALESCE(series_date, due_date) = ? AND is_exception = 1 AND deleted_at IS NULL",
      )
      .get(id, occurrenceDate) as { id: string } | undefined;
    if (exception) {
      db.prepare("UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ?").run(now, now, exception.id);
      return getTask(db, id);
    }
    if (takenOccurrences(db, id).has(occurrenceDate)) return getTask(db, id);
    const virtual = occurrenceTask(row, [], {
      date: occurrenceDate,
      at: parse(occurrenceDate, 'yyyy-MM-dd', new Date()),
    });
    const copyId = uid();
    db.prepare(`INSERT INTO tasks (${COLS.join(', ')}) VALUES (${P})`).run(
      copyId,
      row.title,
      row.description,
      row.project_id,
      'done',
      row.priority,
      occurrenceDate,
      row.due_time,
      virtual.scheduledStart,
      virtual.scheduledEnd,
      row.estimate_minutes,
      id,
      null,
      0,
      now,
      0,
      now,
      now,
      null,
      occurrenceDate,
      0,
    );
    db.prepare(
      'INSERT OR IGNORE INTO task_tags (task_id, tag_id) SELECT ?, tag_id FROM task_tags WHERE task_id = ?',
    ).run(copyId, id);
  } else {
    db.prepare("UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
  }
  return getTask(db, id);
}

/** Снимает отметку о выполнении — у задачи целиком или у одного повтора. */
export function uncompleteTask(db: DB, id: string, occurrenceDate?: DateString): Task | null {
  const row = getTaskRow(db, id);
  if (!row) return null;
  const now = new Date().toISOString();
  const reopen = db.prepare(
    "UPDATE tasks SET status = 'todo', completed_at = NULL, updated_at = ? WHERE id = ?",
  );
  if (occurrenceDate && row.rrule) {
    db.prepare(
      "UPDATE tasks SET status = 'todo', completed_at = NULL, updated_at = ? WHERE parent_id = ? AND COALESCE(series_date, due_date) = ? AND is_exception = 1 AND deleted_at IS NULL",
    ).run(now, id, occurrenceDate);
    db.prepare(
      'DELETE FROM tasks WHERE parent_id = ? AND COALESCE(series_date, due_date) = ? AND is_exception = 0',
    ).run(id, occurrenceDate);
    if (isClosing(row.status)) reopen.run(now, id);
    return getTask(db, id);
  }
  if (row.parent_id) {
    const master = getTaskRow(db, row.parent_id);
    // Изменённый отдельный повтор — самостоятельная задача: снимаем отметку только с него.
    if (master?.rrule && !row.is_exception) {
      // Выполненный повтор повторяющейся задачи хранится её подзадачей: убираем копию и возвращаем серию в работу.
      // Обычная подзадача сюда не попадает — она снимается как любая другая задача.
      db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
      if (isClosing(master.status)) reopen.run(now, master.id);
      return getTask(db, master.id);
    }
  }
  reopen.run(now, id);
  return getTask(db, id);
}

/** Перестановка: для каждой колонки — задачи по порядку и, при необходимости, новый статус/проект. */
export function reorderTasks(
  db: DB,
  columns: Array<{ status?: TaskStatus; projectId?: string | null; ids: string[] }>,
): void {
  const now = new Date().toISOString();
  const update = db.prepare(
    'UPDATE tasks SET position = ?, status = COALESCE(?, status), project_id = COALESCE(?, project_id), updated_at = ? WHERE id = ?',
  );
  for (const column of columns) {
    column.ids.forEach((taskId, index) => {
      update.run(index * 10, column.status ?? null, column.projectId ?? null, now, taskId);
    });
  }
}

/**
 * В корзину. С occurrenceDate (и scope != all) удаляется только один повтор серии — он становится
 * изменённым повтором-надгробием (is_exception = 1), чтобы серия больше его не предлагала.
 * scope = all у задачи-исключения отправляет в корзину всю серию.
 */
export function softDeleteTask(
  db: DB,
  id: string,
  scope?: 'one' | 'all',
  occurrenceDate?: DateString,
): boolean {
  const row = getTaskRow(db, id);
  if (!row || row.deleted_at) return false;
  const now = new Date().toISOString();
  if (!row.rrule && row.parent_id && scope === 'all') {
    const master = getTaskRow(db, row.parent_id);
    if (master?.rrule) return softDeleteTask(db, master.id, 'all');
  }
  if (row.rrule && occurrenceDate && scope !== 'all') {
    const existing = db
      .prepare(
        "SELECT id FROM tasks WHERE parent_id = ? AND COALESCE(series_date, due_date) = ? AND is_exception = 1 AND deleted_at IS NULL",
      )
      .get(id, occurrenceDate) as { id: string } | undefined;
    if (existing) {
      db.prepare('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, existing.id);
      return true;
    }
    const virtual = occurrenceTask(row, [], {
      date: occurrenceDate,
      at: parse(occurrenceDate, 'yyyy-MM-dd', new Date()),
    });
    const tombstoneId = uid();
    db.prepare(`INSERT INTO tasks (${COLS.join(', ')}) VALUES (${P})`).run(
      tombstoneId,
      row.title,
      row.description,
      row.project_id,
      row.status,
      row.priority,
      occurrenceDate,
      row.due_time,
      virtual.scheduledStart,
      virtual.scheduledEnd,
      row.estimate_minutes,
      id,
      null,
      row.inbox,
      row.completed_at,
      nextPosition(db),
      now,
      now,
      now,
      occurrenceDate,
      1,
    );
    db.prepare(
      'INSERT OR IGNORE INTO task_tags (task_id, tag_id) SELECT ?, tag_id FROM task_tags WHERE task_id = ?',
    ).run(tombstoneId, id);
    return true;
  }
  const result = db
    .prepare(
      'UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE (id = ? OR parent_id = ?) AND deleted_at IS NULL',
    )
    .run(now, now, id, id);
  return Number(result.changes) > 0;
}

export function restoreTask(db: DB, id: string): boolean {
  const result = db
    .prepare('UPDATE tasks SET deleted_at = NULL WHERE (id = ? OR parent_id = ?) AND deleted_at IS NOT NULL')
    .run(id, id);
  return Number(result.changes) > 0;
}

export function purgeTask(db: DB, id: string): void {
  db.prepare('DELETE FROM tasks WHERE parent_id = ?').run(id);
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
}
