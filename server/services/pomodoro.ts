import { endOfDay, parse, startOfDay } from 'date-fns';
import type { DB } from '../db';
import { badRequest } from '../lib/http';
import type { DateString, PomodoroSession } from '../../shared/types';
import { uid } from '../../shared/utils';

export type SessionRow = {
  id: string;
  task_id: string | null;
  kind: 'focus' | 'short' | 'long';
  started_at: string;
  ended_at: string;
};

export type SessionInput = {
  taskId?: string | null;
  kind: 'focus' | 'short' | 'long';
  startedAt: string;
  endedAt: string;
};

const COLUMNS = 'id, task_id, kind, started_at, ended_at';
const MAX_SESSION_MS = 4 * 60 * 60000;

function toSession(row: SessionRow): PomodoroSession {
  return {
    id: row.id,
    taskId: row.task_id,
    kind: row.kind,
    startedAt: row.started_at,
    endedAt: row.ended_at,
  };
}

/** Границы локальных дат включительно → границы в UTC. */
function dayBounds(from: DateString, to: DateString): [string, string] {
  return [
    startOfDay(parse(from, 'yyyy-MM-dd', new Date())).toISOString(),
    endOfDay(parse(to, 'yyyy-MM-dd', new Date())).toISOString(),
  ];
}

export function addSession(db: DB, input: SessionInput): PomodoroSession {
  const start = new Date(input.startedAt).getTime();
  const end = new Date(input.endedAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw badRequest('Конец сессии должен быть позже начала');
  }
  if (end - start > MAX_SESSION_MS) throw badRequest('Сессия не может длиться дольше 4 часов');
  if (input.taskId && !db.prepare('SELECT 1 FROM tasks WHERE id = ?').get(input.taskId)) {
    throw badRequest('Задача не найдена');
  }
  const id = uid();
  db.prepare(`INSERT INTO pomodoro_sessions (${COLUMNS}) VALUES (?, ?, ?, ?, ?)`).run(
    id,
    input.taskId ?? null,
    input.kind,
    input.startedAt,
    input.endedAt,
  );
  const row = db.prepare(`SELECT ${COLUMNS} FROM pomodoro_sessions WHERE id = ?`).get(id) as unknown as SessionRow;
  return toSession(row);
}

export function listSessions(db: DB, from: DateString, to: DateString): PomodoroSession[] {
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM pomodoro_sessions WHERE started_at >= ? AND started_at <= ? ORDER BY started_at`)
    .all(...dayBounds(from, to)) as unknown as SessionRow[];
  return rows.map(toSession);
}

/** Суммарные минуты сфокусированной работы за период. */
export function focusMinutes(db: DB, from: DateString, to: DateString): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM((julianday(ended_at) - julianday(started_at)) * 1440), 0) AS minutes
       FROM pomodoro_sessions WHERE kind = 'focus' AND started_at >= ? AND started_at <= ?`,
    )
    .get(...dayBounds(from, to)) as { minutes: number };
  return Math.round(row.minutes);
}

export function todayPomodoroCount(db: DB, date: DateString): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM pomodoro_sessions WHERE kind = 'focus' AND started_at >= ? AND started_at <= ?`)
    .get(...dayBounds(date, date)) as { c: number };
  return row.c;
}
