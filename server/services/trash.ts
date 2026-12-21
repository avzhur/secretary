import { addDays } from 'date-fns';
import { tx, type DB } from '../db';
import type { TrashItem, TrashType } from '../../shared/types';
import type { LinkEnd } from './links';
import { purgeLinks } from './links';
import { purgeEvent, restoreEvent } from './events';
import { purgeHabit, restoreHabit } from './habits';
import { noteTitle, purgeNote, restoreNote } from './notes';
import { purgeProject, restoreProject } from './projects';
import { purgeTask, restoreTask } from './tasks';
import { pruneUnusedTags } from './tags';

type TrashRow = { id: string; title: string; deleted_at: string };

/**
 * Содержимое корзины. Подзадача, удалённая вместе с родителем, и выполненный повтор
 * повторяющейся задачи не показываются — они возвращаются вместе с родителем.
 */
export function listTrash(db: DB): TrashItem[] {
  const out: TrashItem[] = [];
  const push = <T extends TrashRow>(type: TrashType, rows: T[], title = (row: T) => row.title): void => {
    for (const row of rows) out.push({ type, id: row.id, title: title(row), deletedAt: row.deleted_at });
  };

  push(
    'task',
    db
      .prepare(
        `SELECT t.id, t.title, t.deleted_at FROM tasks t
         WHERE t.deleted_at IS NOT NULL AND (
           t.parent_id IS NULL OR NOT EXISTS (
             SELECT 1 FROM tasks p WHERE p.id = t.parent_id AND (p.rrule IS NOT NULL OR p.deleted_at IS NOT NULL)))`,
      )
      .all() as TrashRow[],
  );
  push(
    'event',
    db
      .prepare('SELECT id, title, deleted_at FROM events WHERE deleted_at IS NOT NULL AND parent_id IS NULL')
      .all() as TrashRow[],
  );
  const notes = db
    .prepare('SELECT id, title, body, deleted_at FROM notes WHERE deleted_at IS NOT NULL')
    .all() as Array<TrashRow & { body: string }>;
  push('note', notes, (row) => noteTitle(row.title, row.body));
  push(
    'project',
    db.prepare('SELECT id, title, deleted_at FROM projects WHERE deleted_at IS NOT NULL').all() as TrashRow[],
  );
  push(
    'habit',
    db.prepare('SELECT id, title, deleted_at FROM habits WHERE deleted_at IS NOT NULL').all() as TrashRow[],
  );
  return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export function restoreItem(db: DB, type: TrashType, id: string): boolean {
  switch (type) {
    case 'task':
      return restoreTask(db, id);
    case 'event':
      return restoreEvent(db, id);
    case 'note':
      return restoreNote(db, id);
    case 'project':
      return restoreProject(db, id);
    case 'habit':
      return restoreHabit(db, id);
    default:
      return false;
  }
}

/** Окончательно удаляет объект вместе со связями, подзадачами и исключениями серии. */
export function purgeItem(db: DB, type: TrashType, id: string): void {
  if (type !== 'habit') purgeLinks(db, { type, id } satisfies LinkEnd);
  switch (type) {
    case 'task':
      purgeTask(db, id);
      return;
    case 'project':
      purgeProject(db, id);
      return;
    case 'event':
      purgeEvent(db, id);
      return;
    case 'note':
      purgeNote(db, id);
      return;
    case 'habit':
      purgeHabit(db, id);
      return;
    default:
      return;
  }
}

/** Окончательно удаляет всё содержимое корзины. Возвращает число удалённых объектов. */
export function emptyTrash(db: DB): number {
  return tx(db, () => {
    let removed = 0;
    for (const item of listTrash(db)) {
      purgeItem(db, item.type, item.id);
      removed += 1;
    }
    // Осиротевшие строки: подзадачи и исключения, чей родитель удалён окончательно раньше
    for (const table of ['tasks', 'events', 'notes', 'projects', 'habits']) {
      removed += Number(db.prepare(`DELETE FROM ${table} WHERE deleted_at IS NOT NULL`).run().changes);
    }
    pruneUnusedTags(db);
    return removed;
  });
}

/** Окончательно удаляет то, что лежит в корзине дольше days дней. Возвращает число удалённых объектов. */
export function purgeOldTrash(db: DB, days = 30): number {
  const cutoff = addDays(new Date(), -days).toISOString();
  return tx(db, () => {
    let removed = 0;
    for (const item of listTrash(db)) {
      if (item.deletedAt >= cutoff) continue;
      purgeItem(db, item.type, item.id);
      removed += 1;
    }
    for (const table of ['tasks', 'events', 'notes', 'projects', 'habits']) {
      removed += Number(
        db.prepare(`DELETE FROM ${table} WHERE deleted_at IS NOT NULL AND deleted_at < ?`).run(cutoff).changes,
      );
    }
    pruneUnusedTags(db);
    return removed;
  });
}
