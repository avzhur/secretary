import type { DB } from '../db';
import { badRequest, notFound } from '../lib/http';
import { listLinks, setLink } from './links';
import { getNote, noteTitle } from './notes';
import { createTask } from './tasks';
import type { Task } from '../../shared/types';

export type NoteTasksResult = { created: Task[]; skipped: number };

const CHECKBOX_RE = /^\s*[-*+]\s+\[( |x|X)\]\s+(.+?)\s*$/;

function normalizeTitle(value: string): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, 300);
}

/** Создаёт задачи из заметки: чек-лист → задача на каждый открытый пункт, иначе одна задача из заголовка и текста. */
export function convertNoteToTasks(db: DB, noteId: string): NoteTasksResult {
  const note = getNote(db, noteId);
  if (!note) throw notFound('Заметка не найдена');
  if (!note.title.trim() && !note.body.trim()) throw badRequest('Заметка пустая — нечего переносить');

  const checkboxes = note.body.split(/\r?\n/).map((line) => CHECKBOX_RE.exec(line)).filter((m): m is RegExpExecArray => Boolean(m));
  let titles: string[];
  if (checkboxes.length > 0) {
    titles = checkboxes
      .filter((match) => match[1] === ' ')
      .map((match) => normalizeTitle(match[2]))
      .filter(Boolean);
    if (titles.length === 0) throw badRequest('В заметке нет открытых пунктов');
  } else {
    titles = [normalizeTitle(noteTitle(note.title, note.body))];
  }

  const linked = new Set(
    listLinks(db, { type: 'note', id: note.id })
      .filter((link) => link.type === 'task')
      .map((link) => link.title.trim().toLowerCase()),
  );
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const title of titles) {
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(title);
  }
  const tags = note.tags.map((tag) => tag.name);
  const created: Task[] = [];
  let skipped = 0;

  for (const title of unique) {
    if (linked.has(title.toLowerCase())) {
      skipped += 1;
      continue;
    }
    const task = createTask(db, {
      title,
      description: checkboxes.length > 0 ? '' : note.body.trim(),
      projectId: note.projectId,
      inbox: note.inbox && !note.projectId,
      tags,
    });
    setLink(db, { type: 'note', id: note.id }, { type: 'task', id: task.id });
    created.push(task);
  }

  return { created, skipped };
}
