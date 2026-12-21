import type { DB } from '../db';
import { tx } from '../db';
import { badRequest } from '../lib/http';
import type { QuickCreateInput } from '../../shared/schemas';
import type { QuickCreateResult } from '../../shared/nlp';
import { toLocalDate } from '../../shared/recurrence';
import { createEvent } from './events';
import { createNote, noteTitle } from './notes';
import { createProject, listProjects } from './projects';
import { getSettings, todayLocal } from './settings';
import { createTask } from './tasks';

/** Находит проект по id или по названию; если по названию и не находит — создаёт. */
function resolveProject(db: DB, input: QuickCreateInput): string | null {
  if (input.projectId) {
    const row = db.prepare('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL').get(input.projectId);
    if (!row) throw badRequest('Проект не найден');
    return input.projectId;
  }
  const title = input.projectTitle?.trim();
  if (!title) return null;
  const wanted = title.toLowerCase();
  const existing = listProjects(db, { includeArchived: true }).find((p) => p.title.toLowerCase() === wanted);
  return (existing ?? createProject(db, { title })).id;
}

/** Создаёт объект из быстрого добавления одним запросом. */
export function quickCreate(db: DB, input: QuickCreateInput): QuickCreateResult {
  return tx(db, () => {
    const projectId = resolveProject(db, input);
    const common = { title: input.title, projectId, tags: input.tags };

    if (input.kind === 'note') {
      const note = createNote(db, { ...common, body: input.body ?? '', inbox: !projectId });
      return { type: 'note', id: note.id, title: noteTitle(note.title, note.body), url: `/notes/${note.id}` };
    }

    if (input.kind === 'event') {
      const day = input.allDay ? (input.dayDate ?? todayLocal()) : null;
      const event = createEvent(
        db,
        {
          ...common,
          kind: input.meeting ? 'meeting' : 'event',
          startAt: day ?? input.startAt ?? todayLocal(),
          // Конец не раньше начала приводит к часу по умолчанию сам createEvent
          endAt: day ?? input.endAt ?? input.startAt ?? todayLocal(),
          allDay: Boolean(day),
          rrule: input.rrule ?? null,
          location: input.location ?? null,
          videoUrl: input.videoUrl ?? null,
          description: input.description ?? '',
        },
        getSettings(db).defaultReminders,
      );
      return { type: 'event', id: event.id, title: event.title, url: `/calendar?date=${toLocalDate(new Date(event.startAt))}` };
    }

    const task = createTask(db, {
      ...common,
      description: input.description ?? '',
      dueDate: input.dueDate ?? null,
      dueTime: input.dueTime ?? null,
      estimateMinutes: input.estimateMinutes ?? null,
      priority: input.priority ?? 0,
      rrule: input.rrule ?? null,
    });
    return { type: 'task', id: task.id, title: task.title, url: `/tasks?open=${task.id}` };
  });
}
