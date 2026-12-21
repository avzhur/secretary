import { addDays, format, subDays } from 'date-fns';
import type { DB } from '../db';
import { notFound } from '../lib/http';
import type { DateString, Habit, HabitWithChecks } from '../../shared/types';
import type { HabitCreateInput } from '../../shared/schemas';
import { uid } from '../../shared/utils';

export type HabitRow = {
  id: string;
  title: string;
  emoji: string | null;
  color: string | null;
  week_days: string;
  target_per_week: number | null;
  position: number;
  created_at: string;
  archived_at: string | null;
  deleted_at: string | null;
};

const COLUMNS =
  'id, title, emoji, color, week_days, target_per_week, position, created_at, archived_at, deleted_at';
const WEEK_DAYS_RE = /^\[[1-7](,[1-7])*\]$/;

export function isoWeekday(date: Date): number {
  return date.getDay() === 0 ? 7 : date.getDay();
}

function parseWeekDays(value: string): number[] {
  if (!WEEK_DAYS_RE.test(value)) return [1, 2, 3, 4, 5, 6, 7];
  return Array.from(new Set(value.slice(1, -1).split(',').map(Number))).sort();
}

export function toHabit(row: HabitRow, checks: DateString[], streak: number): HabitWithChecks {
  return {
    id: row.id,
    title: row.title,
    emoji: row.emoji,
    color: row.color,
    weekDays: parseWeekDays(row.week_days),
    targetPerWeek: row.target_per_week,
    position: row.position,
    createdAt: row.created_at,
    archivedAt: row.archived_at,
    deletedAt: row.deleted_at,
    checks,
    streak,
  };
}

/** Сколько запланированных дней подряд отмечено. Сегодня не ломает серию, пока день не кончился. */
export function computeStreak(checked: Set<string>, weekDays: number[], today: Date): number {
  const scheduled = (d: Date): boolean => weekDays.includes(isoWeekday(d));
  const key = (d: Date): string => format(d, 'yyyy-MM-dd');
  let cursor = scheduled(today) && !checked.has(key(today)) ? subDays(today, 1) : today;
  let streak = 0;
  for (let i = 0; i < 3660; i++) {
    if (scheduled(cursor)) {
      if (!checked.has(key(cursor))) break;
      streak += 1;
    }
    cursor = subDays(cursor, 1);
  }
  return streak;
}

export interface HabitFilter {
  includeArchived?: boolean;
  /** С какой даты отдавать отметки (по умолчанию — 84 дня назад). */
  checksFrom?: DateString;
}

export function listHabits(db: DB, filter: HabitFilter = {}): HabitWithChecks[] {
  const where = ['deleted_at IS NULL'];
  if (!filter.includeArchived) where.push('archived_at IS NULL');
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM habits WHERE ${where.join(' AND ')} ORDER BY position, created_at`)
    .all() as unknown as HabitRow[];
  if (rows.length === 0) return [];
  const today = new Date();
  const checksFrom = filter.checksFrom ?? format(addDays(today, -84), 'yyyy-MM-dd');
  const placeholders = rows.map(() => '?').join(',');
  const checkRows = db
    .prepare(
      `SELECT habit_id, date FROM habit_checks WHERE date >= ? AND habit_id IN (${placeholders}) ORDER BY date`,
    )
    .all(checksFrom, ...rows.map((r) => r.id)) as unknown as Array<{ habit_id: string; date: string }>;
  const byHabit = new Map<string, string[]>();
  for (const c of checkRows) byHabit.set(c.habit_id, [...(byHabit.get(c.habit_id) ?? []), c.date]);
  return rows.map((row) => {
    const checks = byHabit.get(row.id) ?? [];
    const weekDays = parseWeekDays(row.week_days);
    return toHabit(row, checks, computeStreak(new Set(checks), weekDays, today));
  });
}

export function getHabit(db: DB, id: string): HabitWithChecks | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM habits WHERE id = ? AND deleted_at IS NULL`).get(id) as
    | HabitRow
    | undefined;
  if (!row) return null;
  const checks = (db.prepare('SELECT date FROM habit_checks WHERE habit_id = ? ORDER BY date').all(id) as unknown as Array<{ date: string }>).map(
    (c) => c.date,
  );
  return toHabit(row, checks, computeStreak(new Set(checks), parseWeekDays(row.week_days), new Date()));
}

export function createHabit(db: DB, input: HabitCreateInput): HabitWithChecks {
  const now = new Date().toISOString();
  const id = uid();
  const max = db.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM habits').get() as { p: number };
  db.prepare(
    `INSERT INTO habits (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.title,
    input.emoji ?? null,
    input.color ?? null,
    JSON.stringify(input.weekDays ?? [1, 2, 3, 4, 5, 6, 7]),
    input.targetPerWeek ?? null,
    max.p + 10,
    now,
    null,
    null,
  );
  return getHabit(db, id)!;
}

export function updateHabit(db: DB, id: string, patch: Partial<HabitCreateInput> & { archived?: boolean }): HabitWithChecks | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM habits WHERE id = ? AND deleted_at IS NULL`).get(id) as
    | HabitRow
    | undefined;
  if (!row) return null;
  const weekDays =
    patch.weekDays && patch.weekDays.length > 0 ? patch.weekDays : parseWeekDays(row.week_days);
  db.prepare(
    `UPDATE habits SET title = ?, emoji = ?, color = ?, week_days = ?, target_per_week = ?, archived_at = ?
     WHERE id = ?`,
  ).run(
    patch.title ?? row.title,
    patch.emoji !== undefined ? patch.emoji : row.emoji,
    patch.color !== undefined ? patch.color : row.color,
    JSON.stringify(Array.from(new Set(weekDays)).sort()),
    patch.targetPerWeek !== undefined ? patch.targetPerWeek : row.target_per_week,
    patch.archived === true ? row.archived_at ?? new Date().toISOString() : patch.archived === false ? null : row.archived_at,
    id,
  );
  return getHabit(db, id);
}

export function archiveHabit(db: DB, id: string, archived: boolean): HabitWithChecks | null {
  return updateHabit(db, id, { archived });
}

/** Отмечает или снимает отметку за дату. Возвращает итоговое состояние. */
export function toggleCheck(db: DB, habitId: string, date: DateString, checked?: boolean): boolean {
  const habit = db.prepare('SELECT id FROM habits WHERE id = ? AND deleted_at IS NULL').get(habitId);
  if (!habit) throw notFound('Привычка не найдена');
  const exists = db.prepare('SELECT 1 FROM habit_checks WHERE habit_id = ? AND date = ?').get(habitId, date);
  const next = checked ?? !exists;
  if (next) {
    db.prepare('INSERT OR IGNORE INTO habit_checks (habit_id, date, created_at) VALUES (?, ?, ?)').run(
      habitId,
      date,
      new Date().toISOString(),
    );
  } else {
    db.prepare('DELETE FROM habit_checks WHERE habit_id = ? AND date = ?').run(habitId, date);
  }
  return next;
}

export function toHabitPlain(h: HabitWithChecks): Habit {
  const { checks: _checks, streak: _streak, ...rest } = h;
  return rest;
}

export function softDeleteHabit(db: DB, id: string): boolean {
  const result = db
    .prepare('UPDATE habits SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
    .run(new Date().toISOString(), id);
  return Number(result.changes) > 0;
}

export function restoreHabit(db: DB, id: string): boolean {
  const result = db.prepare('UPDATE habits SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL').run(id);
  return Number(result.changes) > 0;
}

export function purgeHabit(db: DB, id: string): void {
  db.prepare('DELETE FROM habits WHERE id = ?').run(id);
}
