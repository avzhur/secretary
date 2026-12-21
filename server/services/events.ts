import { addDays, endOfDay, parse, startOfDay } from 'date-fns';
import type { DB } from '../db';
import { badRequest } from '../lib/http';
import { expandRecurrence, parseRRule, toLocalDate, toLocalTime, toRRule } from '../../shared/recurrence';
import type { EventCreateInput, EventUpdateInput } from '../../shared/schemas';
import type { DateString, EventItem, EventKind, EventParticipant, EventStatus, Tag } from '../../shared/types';
import { isValidDateString } from '../../shared/validate';
import { uid } from '../../shared/utils';
import { escapeLike, likeClause } from './search';
import { assertProject } from './projects';
import { normalizeRrule } from './tasks';
import { loadTags, syncTags } from './tags';

export type EventRow = {
  id: string;
  title: string;
  kind: EventKind;
  description: string;
  location: string | null;
  video_url: string | null;
  start_at: string;
  end_at: string;
  all_day: number;
  project_id: string | null;
  rrule: string | null;
  reminders: string;
  participants: string;
  agenda: string;
  status: EventStatus;
  parent_id: string | null;
  original_start: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

const COLS = [
  'id',
  'title',
  'kind',
  'description',
  'location',
  'video_url',
  'start_at',
  'end_at',
  'all_day',
  'project_id',
  'rrule',
  'reminders',
  'participants',
  'agenda',
  'status',
  'parent_id',
  'original_start',
  'created_at',
  'updated_at',
  'deleted_at',
];
const COLUMNS = COLS.join(', ');
const P = COLS.map(() => '?').join(', ');
const DEFAULT_DURATION_MS = 60 * 60000;
/** Напоминание о событии на весь день по умолчанию — в 9:00 того же дня. */
const ALL_DAY_DEFAULT_REMINDER = 9 * 60;

function parseArray<T>(value: string): T[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function toEvent(
  row: EventRow,
  tags: Tag[],
  extra: { recurrenceId?: string | null; virtual?: boolean } = {},
): EventItem {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    description: row.description,
    location: row.location,
    videoUrl: row.video_url,
    startAt: row.start_at,
    endAt: row.end_at,
    allDay: Boolean(row.all_day),
    projectId: row.project_id,
    rrule: row.rrule,
    reminders: parseArray<number>(row.reminders),
    participants: parseArray<EventParticipant>(row.participants),
    agenda: row.agenda,
    status: row.status,
    parentId: row.parent_id,
    originalStart: row.original_start,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    tags,
    recurrenceId: extra.recurrenceId ?? null,
    isVirtualOccurrence: Boolean(extra.virtual),
  };
}

export function getEventRow(db: DB, id: string): EventRow | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM events WHERE id = ?`).get(id) as EventRow | undefined;
}

export function getEvent(db: DB, id: string): EventItem | null {
  const row = getEventRow(db, id);
  if (!row || row.deleted_at) return null;
  return toEvent(row, loadTags(db, 'event_tags', [id]).get(id) ?? []);
}

function dateOf(value: string): DateString {
  return isValidDateString(value) ? value : toLocalDate(new Date(value));
}

function daySpan(start: DateString, end: DateString): number {
  const a = parse(start, 'yyyy-MM-dd', new Date());
  const b = parse(end, 'yyyy-MM-dd', new Date());
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000));
}

export type Times = {
  startAt: string;
  endAt: string;
}

/** Приводит границы к порядку: конец не раньше начала, у события без конца — час. */
function normalizeTimes(allDay: boolean, startIn: string, endIn: string): Times {
  if (allDay) {
    const startAt = dateOf(startIn);
    const endAt = dateOf(endIn);
    return { startAt, endAt: endAt < startAt ? startAt : endAt };
  }
  const s = new Date(startIn);
  if (Number.isNaN(s.getTime())) throw badRequest('Некорректное время начала');
  const e = new Date(endIn);
  const startAt = s.toISOString();
  const endAt =
    Number.isNaN(e.getTime()) || e.getTime() <= s.getTime()
      ? new Date(s.getTime() + DEFAULT_DURATION_MS).toISOString()
      : e.toISOString();
  return { startAt, endAt };
}

function rruleStart(allDay: boolean, startAt: string): DateString {
  return allDay ? startAt : toLocalDate(new Date(startAt));
}

/** При переносе серии на другой день недели еженедельное правило следует за новым днём. */
function adjustRule(ruleValue: string | null, startDate: DateString): string | null {
  const rule = parseRRule(ruleValue);
  if (!rule) return ruleValue;
  if (rule.freq === 'WEEKLY' && rule.byDay && rule.byDay.length === 1) {
    const weekday = (parse(startDate, 'yyyy-MM-dd', new Date()).getDay() + 6) % 7;
    if (!rule.byDay.includes(weekday)) return toRRule({ ...rule, byDay: [weekday] });
  }
  return ruleValue;
}

type EventWriteData = {
  title: string;
  kind: EventKind;
  description: string;
  location: string | null;
  videoUrl: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  projectId: string | null;
  rrule: string | null;
  reminders: number[];
  participants: EventParticipant[];
  agenda: string;
  status: EventStatus;
  tags?: string[];
  parent?: { parentId: string; originalStart: string };
}

/** Вставляет или полностью перезаписывает строку события. */
function writeEvent(db: DB, id: string, base: EventRow | null, data: EventWriteData): EventRow {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO events (${COLUMNS}) VALUES (${P})
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title, kind = excluded.kind, description = excluded.description,
       location = excluded.location, video_url = excluded.video_url, start_at = excluded.start_at,
       end_at = excluded.end_at, all_day = excluded.all_day, project_id = excluded.project_id,
       rrule = excluded.rrule, reminders = excluded.reminders, participants = excluded.participants,
       agenda = excluded.agenda, status = excluded.status, updated_at = excluded.updated_at`,
  ).run(
    id,
    data.title,
    data.kind,
    data.description,
    data.location,
    data.videoUrl,
    data.startAt,
    data.endAt,
    data.allDay ? 1 : 0,
    data.projectId,
    data.rrule,
    JSON.stringify(data.reminders),
    JSON.stringify(data.participants),
    data.agenda,
    data.status,
    base?.parent_id ?? data.parent?.parentId ?? null,
    base?.original_start ?? data.parent?.originalStart ?? null,
    base?.created_at ?? now,
    now,
    base?.deleted_at ?? null,
  );
  if (data.tags !== undefined) syncTags(db, 'event_tags', id, data.tags);
  return getEventRow(db, id)!;
}

export function createEvent(db: DB, input: EventCreateInput, defaultReminders: number[]): EventItem {
  assertProject(db, input.projectId);
  const allDay = input.allDay ?? (isValidDateString(input.startAt) && isValidDateString(input.endAt));
  const times = normalizeTimes(allDay, input.startAt, input.endAt);
  const id = uid();
  writeEvent(db, id, null, {
    title: input.title,
    kind: input.kind ?? 'event',
    description: input.description ?? '',
    location: input.location ?? null,
    videoUrl: input.videoUrl ?? null,
    ...times,
    allDay,
    projectId: input.projectId ?? null,
    rrule: normalizeRrule(input.rrule ?? null, rruleStart(allDay, times.startAt)),
    reminders: input.reminders ?? (allDay ? [ALL_DAY_DEFAULT_REMINDER] : defaultReminders),
    participants: input.participants ?? [],
    agenda: input.agenda ?? '',
    status: input.status ?? 'planned',
    tags: input.tags,
  });
  return getEvent(db, id)!;
}

export type EventListOptions = {
  /** Диапазон по локальным датам включительно. */
  from: DateString;
  to: DateString;
  kind?: EventKind;
}

function occurrenceKey(masterId: string, originalStart: string): string {
  return `${masterId}@${originalStart}`;
}

/** Границы повтора серии, если бы он не был изменён. */
function occurrenceBounds(master: EventRow, occurrenceStart: string): Times {
  if (master.all_day) {
    const base = parse(occurrenceStart, 'yyyy-MM-dd', new Date());
    return {
      startAt: occurrenceStart,
      endAt: toLocalDate(addDays(base, daySpan(master.start_at, master.end_at))),
    };
  }
  const duration = new Date(master.end_at).getTime() - new Date(master.start_at).getTime();
  return { startAt: occurrenceStart, endAt: new Date(new Date(occurrenceStart).getTime() + duration).toISOString() };
}

/**
 * События в диапазоне. Повторяющиеся разворачиваются по повторам: id указывает на серию,
 * recurrenceId — на конкретный повтор. Исключения серии возвращаются как отдельные строки.
 */
export function listEvents(db: DB, options: EventListOptions): EventItem[] {
  const fromD = parse(options.from, 'yyyy-MM-dd', new Date());
  const toD = parse(options.to, 'yyyy-MM-dd', new Date());
  const rangeStart = startOfDay(fromD);
  const rangeEnd = endOfDay(toD);

  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM events
       WHERE deleted_at IS NULL AND status != 'cancelled' AND (
         rrule IS NOT NULL OR
         (all_day = 0 AND start_at < ? AND end_at > ?) OR
         (all_day = 1 AND start_at <= ? AND end_at >= ?)
       )
       ORDER BY start_at`,
    )
    .all(
      rangeEnd.toISOString(),
      rangeStart.toISOString(),
      toLocalDate(addDays(toD, 1)),
      toLocalDate(addDays(fromD, -1)),
    ) as EventRow[];

  const masterIds = rows.filter((r) => r.rrule).map((r) => r.id);
  const overrideMap = new Map<string, EventRow>();
  for (let i = 0; i < masterIds.length; i += 200) {
    const chunk = masterIds.slice(i, i + 200);
    const overrides = db
      .prepare(
        `SELECT ${COLUMNS} FROM events
         WHERE deleted_at IS NULL AND parent_id IN (${chunk.map(() => '?').join(',')})`,
      )
      .all(...chunk) as EventRow[];
    for (const o of overrides) {
      if (o.parent_id && o.original_start) overrideMap.set(occurrenceKey(o.parent_id, o.original_start), o);
    }
  }

  const allIds = Array.from(new Set([...rows.map((r) => r.id), ...Array.from(overrideMap.values(), (r) => r.id)]));
  const tagMap = loadTags(db, 'event_tags', allIds);
  const result: EventItem[] = [];

  const overlapsRange = (row: EventRow): boolean =>
    row.all_day
      ? row.start_at <= options.to && row.end_at >= options.from
      : new Date(row.start_at) < rangeEnd && new Date(row.end_at) > rangeStart;

  const push = (row: EventRow, extra: Parameters<typeof toEvent>[2] = {}) => {
    if (row.status === 'cancelled') return;
    if (options.kind && row.kind !== options.kind) return;
    if (!overlapsRange(row)) return;
    result.push(toEvent(row, tagMap.get(row.id) ?? [], extra));
  };

  for (const row of rows) {
    // Исключения серий попадают в список только вместе со своей серией
    if (row.parent_id) continue;
    const rule = row.rrule ? parseRRule(row.rrule) : null;
    if (!rule) {
      push(row);
      continue;
    }
    const allDay = Boolean(row.all_day);
    const start = new Date(row.start_at);
    const durationMs = allDay ? 0 : new Date(row.end_at).getTime() - start.getTime();
    const span = allDay ? daySpan(row.start_at, row.end_at) : 0;
    // Повтор может начаться до диапазона, а закончиться уже в нём.
    const expandFrom = allDay ? startOfDay(addDays(fromD, -span)) : new Date(rangeStart.getTime() - durationMs);
    const starts = expandRecurrence(
      rule,
      { date: rruleStart(allDay, row.start_at), time: allDay ? null : toLocalTime(start) },
      expandFrom,
      rangeEnd,
    );
    const visited = new Set<string>();
    for (const at of starts) {
      const originalStart = allDay ? toLocalDate(at) : at.toISOString();
      const key = occurrenceKey(row.id, originalStart);
      visited.add(key);
      const override = overrideMap.get(key);
      if (override) {
        push(override);
        continue;
      }
      const endAt = allDay ? toLocalDate(addDays(at, span)) : new Date(at.getTime() + durationMs).toISOString();
      push({ ...row, start_at: originalStart, end_at: endAt }, { recurrenceId: key, virtual: true });
    }
    // Исключения, перенесённые в диапазон с других повторов
    for (const [key, override] of overrideMap) {
      if (override.parent_id === row.id && !visited.has(key)) push(override);
    }
  }
  return result.sort((a, b) => (a.startAt < b.startAt ? -1 : a.startAt > b.startAt ? 1 : 0));
}

/** События по части названия — для ассистента. */
export function findEventsByTitle(db: DB, query: string, limit = 5): EventItem[] {
  const like = `%${escapeLike(query.trim())}%`;
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM events
       WHERE deleted_at IS NULL AND status = 'planned' AND parent_id IS NULL AND ${likeClause('title')}
       ORDER BY start_at LIMIT ?`,
    )
    .all(like, limit) as EventRow[];
  const tagMap = loadTags(db, 'event_tags', rows.map((r) => r.id));
  return rows.map((row) => toEvent(row, tagMap.get(row.id) ?? []));
}

export function updateEvent(db: DB, id: string, patch: EventUpdateInput): EventItem | null {
  const row = getEventRow(db, id);
  if (!row || row.deleted_at) return null;
  assertProject(db, patch.projectId);
  if (row.rrule && patch.occurrenceStart && patch.scope !== 'all') {
    return updateOccurrence(db, row, patch.occurrenceStart, patch);
  }
  const allDay = patch.allDay ?? Boolean(row.all_day);
  const times = normalizeTimes(allDay, patch.startAt ?? row.start_at, patch.endAt ?? row.end_at);
  const start = rruleStart(allDay, times.startAt);
  writeEvent(db, id, row, {
    title: patch.title ?? row.title,
    kind: patch.kind ?? row.kind,
    description: patch.description ?? row.description,
    location: patch.location !== undefined ? patch.location : row.location,
    videoUrl: patch.videoUrl !== undefined ? patch.videoUrl : row.video_url,
    ...times,
    allDay,
    projectId: patch.projectId !== undefined ? patch.projectId : row.project_id,
    rrule:
      patch.rrule !== undefined
        ? normalizeRrule(patch.rrule, start)
        : row.rrule
          ? adjustRule(row.rrule, start)
          : null,
    reminders: patch.reminders ?? parseArray<number>(row.reminders),
    participants: patch.participants ?? parseArray<EventParticipant>(row.participants),
    agenda: patch.agenda ?? row.agenda,
    status: patch.status ?? row.status,
    tags: patch.tags,
  });
  return getEvent(db, id);
}

/** Правка одного повтора серии: создаётся исключение (дочерняя строка) либо обновляется существующее. */
function updateOccurrence(db: DB, master: EventRow, occurrenceStart: string, patch: EventUpdateInput): EventItem | null {
  const allDay = Boolean(master.all_day);
  const existing = db
    .prepare(`SELECT ${COLUMNS} FROM events WHERE parent_id = ? AND original_start = ? AND deleted_at IS NULL`)
    .get(master.id, occurrenceStart) as EventRow | undefined;
  const bounds = existing
    ? { startAt: existing.start_at, endAt: existing.end_at }
    : occurrenceBounds(master, occurrenceStart);
  const times = normalizeTimes(allDay, patch.startAt ?? bounds.startAt, patch.endAt ?? bounds.endAt);
  const source = existing ?? master;
  const id = existing?.id ?? uid();
  writeEvent(db, id, existing ?? null, {
    title: patch.title ?? source.title,
    kind: patch.kind ?? source.kind,
    description: patch.description ?? source.description,
    location: patch.location !== undefined ? patch.location : source.location,
    videoUrl: patch.videoUrl !== undefined ? patch.videoUrl : source.video_url,
    ...times,
    allDay,
    projectId: patch.projectId !== undefined ? patch.projectId : source.project_id,
    rrule: null,
    reminders: patch.reminders ?? parseArray<number>(source.reminders),
    participants: patch.participants ?? parseArray<EventParticipant>(source.participants),
    agenda: patch.agenda ?? source.agenda,
    status: patch.status ?? 'planned',
    tags: patch.tags,
    parent: { parentId: master.id, originalStart: occurrenceStart },
  });
  if (!existing && patch.tags === undefined) copyTags(db, master.id, id);
  return getEvent(db, id);
}

function copyTags(db: DB, fromId: string, toId: string): void {
  db.prepare(
    'INSERT OR IGNORE INTO event_tags (event_id, tag_id) SELECT ?, tag_id FROM event_tags WHERE event_id = ?',
  ).run(toId, fromId);
}

/** Отмена одного повтора серии — через исключение со статусом «отменено». */
function cancelOccurrence(db: DB, master: EventRow, occurrenceStart: string): void {
  const existing = db
    .prepare('SELECT id FROM events WHERE parent_id = ? AND original_start = ? AND deleted_at IS NULL')
    .get(master.id, occurrenceStart) as { id: string } | undefined;
  if (existing) {
    db.prepare("UPDATE events SET status = 'cancelled', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      existing.id,
    );
    return;
  }
  const id = uid();
  writeEvent(db, id, null, {
    title: master.title,
    kind: master.kind,
    description: master.description,
    location: master.location,
    videoUrl: master.video_url,
    ...occurrenceBounds(master, occurrenceStart),
    allDay: Boolean(master.all_day),
    projectId: master.project_id,
    rrule: null,
    reminders: parseArray<number>(master.reminders),
    participants: parseArray<EventParticipant>(master.participants),
    agenda: master.agenda,
    status: 'cancelled',
    parent: { parentId: master.id, originalStart: occurrenceStart },
  });
  copyTags(db, master.id, id);
}

/**
 * Удаление. С occurrenceStart (и scope != all) отменяется только один повтор серии,
 * иначе — в корзину уходит вся серия или одиночное событие.
 */
export function deleteEvent(db: DB, id: string, scope?: 'one' | 'all', occurrenceStart?: string): boolean {
  const row = getEventRow(db, id);
  if (!row || row.deleted_at) return false;
  // Удаление исключения означает отмену этого повтора: иначе на его место вернулся бы повтор серии
  if (!row.rrule && row.parent_id && scope !== 'all') {
    return deleteEvent(db, row.parent_id, 'one', row.original_start ?? undefined);
  }
  if (row.rrule && occurrenceStart && scope !== 'all') {
    cancelOccurrence(db, row, occurrenceStart);
    return true;
  }
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE events SET deleted_at = ?, updated_at = ? WHERE (id = ? OR parent_id = ?) AND deleted_at IS NULL',
  ).run(now, now, id, id);
  return true;
}

export function restoreEvent(db: DB, id: string): boolean {
  const result = db
    .prepare('UPDATE events SET deleted_at = NULL WHERE (id = ? OR parent_id = ?) AND deleted_at IS NOT NULL')
    .run(id, id);
  return Number(result.changes) > 0;
}

export function purgeEvent(db: DB, id: string): void {
  db.prepare('DELETE FROM events WHERE parent_id = ?').run(id);
  db.prepare('DELETE FROM events WHERE id = ?').run(id);
}

export function listDeletedEvents(db: DB): EventItem[] {
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM events WHERE deleted_at IS NOT NULL AND parent_id IS NULL ORDER BY deleted_at DESC`)
    .all() as EventRow[];
  const tagMap = loadTags(db, 'event_tags', rows.map((r) => r.id));
  return rows.map((row) => toEvent(row, tagMap.get(row.id) ?? []));
}

/** Конкретный повтор серии — исключение, если оно есть, иначе виртуальный повтор. */
export function getOccurrence(db: DB, seriesId: string, occurrenceStart: string): EventItem | null {
  const master = getEventRow(db, seriesId);
  if (!master || master.deleted_at) return null;
  if (!master.rrule) return getEvent(db, seriesId);
  const override = db
    .prepare(`SELECT ${COLUMNS} FROM events WHERE parent_id = ? AND original_start = ? AND deleted_at IS NULL`)
    .get(seriesId, occurrenceStart) as EventRow | undefined;
  if (override) return toEvent(override, loadTags(db, 'event_tags', [override.id]).get(override.id) ?? []);
  return toEvent(
    { ...master, ...occurrenceBounds(master, occurrenceStart) },
    loadTags(db, 'event_tags', [master.id]).get(master.id) ?? [],
    { recurrenceId: occurrenceKey(seriesId, occurrenceStart), virtual: true },
  );
}

/** События проекта для его страницы: предстоящие (с повторами серий) и прошедшие. */
export function listEventsForProject(
  db: DB,
  projectId: string,
  today: DateString,
  horizonDays = 60,
): { upcoming: EventItem[]; past: EventItem[] } {
  const from = parse(today, 'yyyy-MM-dd', new Date());
  const upcoming = listEvents(db, { from: today, to: toLocalDate(addDays(from, horizonDays)) }).filter(
    (e) => e.projectId === projectId,
  );
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM events
       WHERE deleted_at IS NULL AND status != 'cancelled' AND parent_id IS NULL AND project_id = ? AND start_at < ?
       ORDER BY start_at DESC LIMIT 30`,
    )
    .all(projectId, startOfDay(from).toISOString()) as EventRow[];
  const tagMap = loadTags(db, 'event_tags', rows.map((r) => r.id));
  return { upcoming, past: rows.map((row) => toEvent(row, tagMap.get(row.id) ?? [])) };
}
