import type { Request } from 'express';
import { Router } from 'express';
import { tx } from '../db';
import { boolParam, h, or404, paramId, parseWith, queryStr } from '../lib/http';
import * as links from '../services/links';
import { convertNoteToTasks } from '../services/noteTasks';
import {
  backlinksToNote,
  createNote,
  getNote,
  listNotes,
  restoreNote,
  softDeleteNote,
  type NoteFilter,
  updateNote,
} from '../services/notes';
import { noteCreateSchema } from '../../shared/schemas';

const router = Router();

function readFilter(req: Request): NoteFilter {
  return {
    projectId: queryStr(req, 'projectId'),
    tag: queryStr(req, 'tag'),
    pinned: boolParam(req, 'pinned'),
    inbox: boolParam(req, 'inbox'),
    search: queryStr(req, 'search'),
  };
}

router.get(
  '/notes',
  h((req, _res, ctx) => listNotes(ctx.db, readFilter(req))),
);

router.post(
  '/notes',
  h((req, _res, ctx) => {
    const note = createNote(ctx.db, parseWith(noteCreateSchema, req.body));
    ctx.sse.changed('note');
    return note;
  }),
);

router.get(
  '/notes/:id',
  h((req, _res, ctx) => {
    const id = paramId(req);
    return {
      note: or404(getNote(ctx.db, id), 'Заметка не найдена'),
      backlinks: backlinksToNote(ctx.db, id),
      links: links.listLinks(ctx.db, { type: 'note', id }),
    };
  }),
);

router.patch(
  '/notes/:id',
  h((req, _res, ctx) => {
    const note = or404(updateNote(ctx.db, paramId(req), parseWith(noteCreateSchema, req.body)), 'Заметка не найдена');
    ctx.sse.changed('note');
    return note;
  }),
);

router.delete(
  '/notes/:id',
  h((req, _res, ctx) => {
    or404(softDeleteNote(ctx.db, paramId(req)), 'Заметка не найдена');
    ctx.sse.changed('note');
    return { ok: true };
  }),
);

router.post(
  '/notes/:id/restore',
  h((req, _res, ctx) => {
    or404(restoreNote(ctx.db, paramId(req)), 'Заметка не найдена');
    ctx.sse.changed('note');
    return { ok: true };
  }),
);

router.post(
  '/notes/:id/tasks',
  h((req, _res, ctx) => {
    const result = tx(ctx.db, () => convertNoteToTasks(ctx.db, paramId(req)));
    if (result.created.length > 0) {
      ctx.sse.changed('task');
      ctx.sse.changed('note');
    }
    return result;
  }),
);

router.get(
  '/notes/:id/links',
  h((req, _res, ctx) => links.listLinks(ctx.db, { type: 'note', id: paramId(req) })),
);

export const notesRouter = router;
