import type { SQLInputValue } from 'node:sqlite';
import type { DB } from '../db';
import type { NoteCreateInput, NoteUpdateInput } from '../../shared/schemas';
import type { Note, Tag } from '../../shared/types';
import { uid } from '../../shared/utils';
import { escapeLike, likeClause } from './search';
import { assertProject } from './projects';
import { loadTags, syncTags } from './tags';

export type NoteRow = {
  id: string;
  title: string;
  body: string;
  project_id: string | null;
  pinned: number;
  inbox: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

const COLS = ['id', 'title', 'body', 'project_id', 'pinned', 'inbox', 'created_at', 'updated_at', 'deleted_at'];
const COLUMNS = COLS.join(', ');

/** Заголовок для списков: если пуст — первая строка текста. */
export function noteTitle(title: string, body: string): string {
  if (title.trim()) return title.trim();
  const line = body
    .split(/\r?\n/)
    .map((l) => l.replace(/^[#>*\d.\s)`]+/, '').replace(/[*_`[\]()#]/g, '').trim())
    .find((l) => l.length > 0);
  return line ? line.slice(0, 80) : 'Без названия';
}

export function toNote(row: NoteRow, tags: Tag[]): Note {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    projectId: row.project_id,
    pinned: Boolean(row.pinned),
    inbox: Boolean(row.inbox),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    tags,
  };
}

export type NoteFilter = {
  projectId?: string;
  tag?: string;
  pinned?: boolean;
  inbox?: boolean;
  search?: string;
  includeDeleted?: boolean;
}

export function listNotes(db: DB, filter: NoteFilter = {}): Note[] {
  const where: string[] = [filter.includeDeleted ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
  const args: SQLInputValue[] = [];
  if (filter.projectId) {
    where.push('n.project_id = ?');
    args.push(filter.projectId);
  }
  if (filter.tag) {
    where.push('n.id IN (SELECT nt.note_id FROM note_tags nt JOIN tags g ON g.id = nt.tag_id WHERE fold(g.name) = fold(?))');
    args.push(filter.tag.replace(/^#/, ''));
  }
  if (filter.pinned !== undefined) {
    where.push('n.pinned = ?');
    args.push(filter.pinned ? 1 : 0);
  }
  if (filter.inbox !== undefined) {
    where.push('n.inbox = ?');
    args.push(filter.inbox ? 1 : 0);
  }
  if (filter.search) {
    const like = `%${escapeLike(filter.search)}%`;
    where.push(`(${likeClause('n.title')} OR ${likeClause('n.body')})`);
    args.push(like, like);
  }
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM notes n WHERE ${where.join(' AND ')} ORDER BY n.pinned DESC, n.updated_at DESC`)
    .all(...args) as NoteRow[];
  const tagMap = loadTags(db, 'note_tags', rows.map((r) => r.id));
  return rows.map((row) => toNote(row, tagMap.get(row.id) ?? []));
}

export function getNoteRow(db: DB, id: string): NoteRow | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM notes n WHERE n.id = ?`).get(id) as NoteRow | undefined;
}

export function getNote(db: DB, id: string): Note | null {
  const row = getNoteRow(db, id);
  if (!row || row.deleted_at) return null;
  return toNote(row, loadTags(db, 'note_tags', [id]).get(id) ?? []);
}

export function createNote(db: DB, input: NoteCreateInput): Note {
  assertProject(db, input.projectId);
  const now = new Date().toISOString();
  const id = uid();
  // Like tasks: a note without a project goes to the inbox by default
  const inbox = input.inbox ?? Boolean(!input.projectId);
  db.prepare(`INSERT INTO notes (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id,
    (input.title ?? '').trim(),
    input.body ?? '',
    input.projectId ?? null,
    input.pinned ? 1 : 0,
    inbox ? 1 : 0,
    now,
    now,
    null,
  );
  if (input.tags) syncTags(db, 'note_tags', id, input.tags);
  return getNote(db, id)!;
}

export function updateNote(db: DB, id: string, patch: NoteUpdateInput): Note | null {
  const row = getNoteRow(db, id);
  if (!row || row.deleted_at) return null;
  assertProject(db, patch.projectId);
  const now = new Date().toISOString();
  let inbox = patch.inbox ?? Boolean(row.inbox);
  if (patch.inbox === undefined && (patch.projectId || patch.pinned)) inbox = false;
  db.prepare(
    'UPDATE notes SET title = ?, body = ?, project_id = ?, pinned = ?, inbox = ?, updated_at = ? WHERE id = ?',
  ).run(
    patch.title !== undefined ? patch.title.trim() : row.title,
    patch.body ?? row.body,
    patch.projectId !== undefined ? patch.projectId : row.project_id,
    patch.pinned ?? Boolean(row.pinned) ? 1 : 0,
    inbox ? 1 : 0,
    now,
    id,
  );
  if (patch.tags) syncTags(db, 'note_tags', id, patch.tags);
  return getNote(db, id);
}

export function softDeleteNote(db: DB, id: string): boolean {
  const result = db
    .prepare('UPDATE notes SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
    .run(new Date().toISOString(), id);
  return Number(result.changes) > 0;
}

export function restoreNote(db: DB, id: string): boolean {
  const result = db.prepare('UPDATE notes SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL').run(id);
  return Number(result.changes) > 0;
}

export function purgeNote(db: DB, id: string): void {
  db.prepare('DELETE FROM notes WHERE id = ?').run(id);
}

/** Заметки, которые ссылаются на данную через [[Заголовок]] или через таблицу связей. */
export function backlinksToNote(db: DB, id: string): Note[] {
  const target = getNote(db, id);
  if (!target) return [];
  const title = noteTitle(target.title, target.body);
  const needle = `%[[${escapeLike(title)}%`;
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM notes n
       WHERE n.deleted_at IS NULL AND n.id != ? AND ${likeClause('n.body')}
       ORDER BY n.updated_at DESC`,
    )
    .all(id, needle) as NoteRow[];
  const tagMap = loadTags(db, 'note_tags', rows.map((r) => r.id));
  return rows.map((row) => toNote(row, tagMap.get(row.id) ?? []));
}

/** Заметка, привязанная к встрече или задаче через связи. */
export function linkedNotes(db: DB, itemType: 'event' | 'task', itemId: string): Note[] {
  const rows = db
    .prepare(
      `SELECT ${COLS.map((c) => `n.${c}`).join(', ')} FROM notes n
       JOIN links l ON (l.to_type = 'note' AND l.to_id = n.id AND l.from_type = ? AND l.from_id = ?)
                   OR (l.from_type = 'note' AND l.from_id = n.id AND l.to_type = ? AND l.to_id = ?)
       WHERE n.deleted_at IS NULL ORDER BY n.updated_at DESC`,
    )
    .all(itemType, itemId, itemType, itemId) as NoteRow[];
  const tagMap = loadTags(db, 'note_tags', rows.map((r) => r.id));
  return rows.map((row) => toNote(row, tagMap.get(row.id) ?? []));
}
