import type { SQLInputValue, SQLOutputValue } from 'node:sqlite';
import type { DB } from '../db';
import type { SearchResultItem } from '../../shared/types';

/** Экранирует спецсимволы LIKE (% _ \\), чтобы поиск воспринимал ввод буквально. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/**
 * Регистрирует функцию свёртки регистра. LIKE в SQLite нечувствителен к регистру только для ASCII,
 * поэтому без неё «встреча» не находила бы «Встреча с Иваном».
 */
export function registerSearchFunctions(db: DB): void {
  db.function(
    'fold',
    { deterministic: true },
    (value: SQLOutputValue): SQLInputValue => (typeof value === 'string' ? value.toLowerCase() : value),
  );
}

/** Условие «столбец содержит текст» без учёта регистра; параметр — %текст% из escapeLike. */
export function likeClause(column: string): string {
  return `fold(${column}) LIKE fold(?) ESCAPE '\\'`;
}

/** Поиск по задачам, встречам, заметкам и проектам. */
export function searchAll(db: DB, query: string, limit = 8): SearchResultItem[] {
  const q = query.trim();
  if (!q) return [];
  const like = `%${escapeLike(q)}%`;
  const out: SearchResultItem[] = [];

  const tasks = db
    .prepare(
      `SELECT t.id, t.title, t.status AS subtitle, t.due_date AS date, p.color
       FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
       WHERE t.deleted_at IS NULL AND t.parent_id IS NULL
         AND (${likeClause('t.title')} OR ${likeClause('t.description')})
       ORDER BY t.updated_at DESC LIMIT ?`,
    )
    .all(like, like, limit) as unknown as SearchResultItem[];
  for (const t of tasks) out.push({ ...t, type: 'task' });

  const events = db
    .prepare(
      `SELECT e.id, e.title, e.kind AS subtitle, e.start_at AS date, p.color
       FROM events e LEFT JOIN projects p ON p.id = e.project_id
       WHERE e.deleted_at IS NULL AND e.status != 'cancelled' AND e.parent_id IS NULL
         AND (${likeClause('e.title')} OR ${likeClause('e.description')} OR ${likeClause('e.location')})
       ORDER BY e.start_at DESC LIMIT ?`,
    )
    .all(like, like, like, limit) as unknown as SearchResultItem[];
  for (const e of events) out.push({ ...e, type: 'event' });

  const notes = db
    .prepare(
      `SELECT n.id, n.title, substr(replace(replace(n.body, char(10), ' '), char(13), ' '), 1, 90) AS subtitle,
              NULL AS date, p.color
       FROM notes n LEFT JOIN projects p ON p.id = n.project_id
       WHERE n.deleted_at IS NULL AND (${likeClause('n.title')} OR ${likeClause('n.body')})
       ORDER BY n.updated_at DESC LIMIT ?`,
    )
    .all(like, like, limit) as unknown as SearchResultItem[];
  for (const n of notes) out.push({ ...n, type: 'note' });

  const projects = db
    .prepare(
      `SELECT id, title, description AS subtitle, deadline AS date, color
       FROM projects WHERE deleted_at IS NULL AND (${likeClause('title')} OR ${likeClause('description')})
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(like, like, limit) as unknown as SearchResultItem[];
  for (const p of projects) out.push({ ...p, type: 'project' });

  return out;
}
