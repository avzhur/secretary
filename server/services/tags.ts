import type { DB } from '../db';
import type { Tag } from '../../shared/types';
import { uid } from '../../shared/utils';

export type TagRow = {
  id: string;
  name: string;
  color: string | null;
  created_at: string;
}

export type TagOwnerTable = 'task_tags' | 'event_tags' | 'note_tags';

function ownerColumn(table: TagOwnerTable): string {
  if (table === 'task_tags') return 'task_id';
  if (table === 'event_tags') return 'event_id';
  return 'note_id';
}

export function toTag(row: TagRow): Tag {
  return { id: row.id, name: row.name, color: row.color };
}

export function normalizeTagName(name: string): string {
  return name.replace(/^#+/, '').trim();
}

function chunked(items: string[], size = 400): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Находит тег по имени (без учёта регистра, в том числе кириллицы) или создаёт новый. */
export function findOrCreateTag(db: DB, rawName: string): TagRow {
  const name = normalizeTagName(rawName);
  if (!name) throw new Error('Пустое имя тега');
  const exact = db.prepare('SELECT * FROM tags WHERE name = ?').get(name) as TagRow | undefined;
  if (exact) return exact;
  const lower = name.toLowerCase();
  const all = db.prepare('SELECT * FROM tags').all() as TagRow[];
  const same = all.find((t) => t.name.toLowerCase() === lower);
  if (same) return same;
  const row: TagRow = { id: uid(), name, color: null, created_at: new Date().toISOString() };
  db.prepare('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)').run(
    row.id,
    row.name,
    row.color,
    row.created_at,
  );
  return row;
}

/** Заменяет набор тегов объекта на переданный список имён. */
export function syncTags(db: DB, table: TagOwnerTable, ownerId: string, names: string[]): void {
  const col = ownerColumn(table);
  const clean = Array.from(new Set(names.map(normalizeTagName).filter(Boolean)));
  db.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).run(ownerId);
  if (clean.length === 0) return;
  const insert = db.prepare(`INSERT OR IGNORE INTO ${table} (${col}, tag_id) VALUES (?, ?)`);
  for (const name of clean) {
    const tag = findOrCreateTag(db, name);
    insert.run(ownerId, tag.id);
  }
}

export function loadTags(db: DB, table: TagOwnerTable, ownerIds: string[]): Map<string, Tag[]> {
  const map = new Map<string, Tag[]>();
  if (ownerIds.length === 0) return map;
  const col = ownerColumn(table);
  for (const chunk of chunked(ownerIds)) {
    const rows = db
      .prepare(
        `SELECT t.${col} AS owner_id, g.id, g.name, g.color FROM ${table} t
         JOIN tags g ON g.id = t.tag_id WHERE t.${col} IN (${chunk.map(() => '?').join(',')})`,
      )
      .all(...chunk) as unknown as Array<TagRow & { owner_id: string }>;
    for (const row of rows) {
      const list = map.get(row.owner_id) ?? [];
      list.push(toTag(row));
      map.set(row.owner_id, list);
    }
  }
  return map;
}

export interface TagWithCount extends Tag {
  count: number;
}

/** Все теги с количеством связанных объектов (задачи + встречи + заметки). */
export function listTags(db: DB): TagWithCount[] {
  // Сортировка по приведённому к нижнему регистру имени: COLLATE NOCASE не знает кириллицу
  const rows = db
    .prepare(
      `SELECT g.id, g.name, g.color,
         (SELECT COUNT(*) FROM task_tags tt WHERE tt.tag_id = g.id) +
         (SELECT COUNT(*) FROM event_tags et WHERE et.tag_id = g.id) +
         (SELECT COUNT(*) FROM note_tags nt WHERE nt.tag_id = g.id) AS count
       FROM tags g ORDER BY fold(g.name)`,
    )
    .all() as unknown as Array<TagRow & { count: number }>;
  return rows.map((r) => ({ ...toTag(r), count: r.count }));
}

/** Удаляет теги, за которыми больше ничего не закреплено. */
export function pruneUnusedTags(db: DB): void {
  db.prepare(
    `DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM task_tags)
       AND id NOT IN (SELECT tag_id FROM event_tags) AND id NOT IN (SELECT tag_id FROM note_tags)`,
  ).run();
}
