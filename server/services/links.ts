import type { DB } from '../db';
import { badRequest } from '../lib/http';
import type { ItemType, LinkInfo } from '../../shared/types';
import { noteTitle } from './notes';

type TargetDef = {
  table: string;
  date: string | null;
  extra: string | null;
}

/** Имена таблиц берутся только из этого списка — значения приходят из enum и не могут быть произвольными. */
const TARGETS: Record<ItemType, TargetDef> = {
  project: { table: 'projects', date: 'deadline', extra: null },
  task: { table: 'tasks', date: 'due_date', extra: 'status' },
  event: { table: 'events', date: 'start_at', extra: 'kind' },
  note: { table: 'notes', date: null, extra: null },
};

export type LinkEnd = {
  type: ItemType;
  id: string;
}

type RawItem = {
  id: string;
  title: string;
  body?: string;
  date: string | null;
  extra: string | null;
  color: string | null;
}

function fetchItems(db: DB, type: ItemType, ids: string[]): RawItem[] {
  if (ids.length === 0) return [];
  const def = TARGETS[type];
  const colorJoin = type === 'project' ? '' : 'LEFT JOIN projects p ON p.id = x.project_id';
  const rows = db
    .prepare(
      `SELECT x.id, x.title, ${type === 'note' ? 'x.body, ' : ''}${def.date ? `x.${def.date} AS date, ` : 'NULL AS date, '}
         ${def.extra ? `x.${def.extra} AS extra, ` : 'NULL AS extra, '}
         ${type === 'project' ? 'x.color' : 'p.color'} AS color
       FROM ${def.table} x ${colorJoin}
       WHERE x.deleted_at IS NULL AND x.id IN (${ids.map(() => '?').join(',')})`,
    )
    .all(...ids) as RawItem[];
  return rows;
}

const EXTRA_LABELS: Record<string, string> = {
  todo: 'задача',
  doing: 'задача в работе',
  done: 'выполненная задача',
  cancelled: 'отменённая задача',
  event: 'событие',
  meeting: 'встреча',
};

export function itemExists(db: DB, end: LinkEnd): boolean {
  return fetchItems(db, end.type, [end.id]).length > 0;
}

/** Связи объекта в обе стороны — что привязано к нему и к чему привязан он. */
export function listLinks(db: DB, end: LinkEnd): LinkInfo[] {
  const rows = db
    .prepare(
      `SELECT from_type, from_id, to_type, to_id FROM links
       WHERE (from_type = ? AND from_id = ?) OR (to_type = ? AND to_id = ?)`,
    )
    .all(end.type, end.id, end.type, end.id) as Array<{
    from_type: ItemType;
    from_id: string;
    to_type: ItemType;
    to_id: string;
  }>;
  const other: LinkEnd[] = rows.map((r) =>
    r.from_type === end.type && r.from_id === end.id
      ? { type: r.to_type, id: r.to_id }
      : { type: r.from_type, id: r.from_id },
  );
  const byType = new Map<ItemType, string[]>();
  for (const o of other) byType.set(o.type, [...(byType.get(o.type) ?? []), o.id]);
  const info = new Map<string, LinkInfo>();
  for (const [type, ids] of byType) {
    for (const item of fetchItems(db, type, Array.from(new Set(ids)))) {
      info.set(`${type}:${item.id}`, {
        type,
        id: item.id,
        title: type === 'note' ? noteTitle(item.title, item.body ?? '') : item.title,
        subtitle: item.extra ? (EXTRA_LABELS[item.extra] ?? item.extra) : type === 'project' ? 'проект' : null,
        color: item.color,
      });
    }
  }
  // Связи, чей объект уже удалён, не показываем
  return other.map((o) => info.get(`${o.type}:${o.id}`)).filter((v): v is LinkInfo => Boolean(v));
}

function canonical(a: LinkEnd, b: LinkEnd): [LinkEnd, LinkEnd] {
  return `${a.type}:${a.id}` <= `${b.type}:${b.id}` ? [a, b] : [b, a];
}

export function setLink(db: DB, a: LinkEnd, b: LinkEnd): void {
  if (a.type === b.type && a.id === b.id) throw badRequest('Нельзя связать объект с самим собой');
  if (!itemExists(db, a) || !itemExists(db, b)) throw badRequest('Один из связываемых объектов не найден');
  const [x, y] = canonical(a, b);
  db.prepare('INSERT OR IGNORE INTO links (from_type, from_id, to_type, to_id, created_at) VALUES (?, ?, ?, ?, ?)').run(
    x.type,
    x.id,
    y.type,
    y.id,
    new Date().toISOString(),
  );
}

export function removeLink(db: DB, a: LinkEnd, b: LinkEnd): boolean {
  const [x, y] = canonical(a, b);
  const result = db.prepare('DELETE FROM links WHERE from_type = ? AND from_id = ? AND to_type = ? AND to_id = ?').run(
    x.type,
    x.id,
    y.type,
    y.id,
  );
  return Number(result.changes) > 0;
}

/** Убирает все связи объекта — вызывается при окончательном удалении. */
export function purgeLinks(db: DB, end: LinkEnd): void {
  db.prepare('DELETE FROM links WHERE (from_type = ? AND from_id = ?) OR (to_type = ? AND to_id = ?)').run(
    end.type,
    end.id,
    end.type,
    end.id,
  );
}
