import type { Request } from 'express';
import { Router } from 'express';
import { addDays } from 'date-fns';
import { badRequest, boundedInt, dateParam, h, or404, paramId, parseWith, queryStr } from '../lib/http';
import { toLocalDate } from '../../shared/recurrence';
import {
  createEvent,
  deleteEvent,
  getEvent,
  getOccurrence,
  listEvents,
  restoreEvent,
  updateEvent,
} from '../services/events';
import * as links from '../services/links';
import { linkedNotes } from '../services/notes';
import { getSettings } from '../services/settings';
import { eventCreateSchema, eventUpdateSchema } from '../../shared/schemas';
import type { EventKind } from '../../shared/types';

const router = Router();

const KINDS: EventKind[] = ['event', 'meeting'];

function kindParam(req: Request): EventKind | undefined {
  const value = queryStr(req, 'kind');
  return value && KINDS.includes(value as EventKind) ? (value as EventKind) : undefined;
}

/** scope=one + occurrenceStart — действие только с одним повтором серии. */
function occurrenceScope(req: Request): ['one' | 'all' | undefined, string | undefined] {
  const scope = queryStr(req, 'scope');
  const occurrenceStart = queryStr(req, 'occurrenceStart');
  if (scope !== undefined && scope !== 'one' && scope !== 'all') throw badRequest('scope должен быть one или all');
  if (scope === 'one' && !occurrenceStart) throw badRequest('Для scope=one нужен occurrenceStart');
  return [scope, occurrenceStart];
}

router.get(
  '/events',
  h((req, _res, ctx) => {
    const from = dateParam(req, 'from');
    const to = dateParam(req, 'to');
    if (!from || !to) throw badRequest('Нужны параметры from и to (ГГГГ-ММ-ДД)');
    if (from > to) throw badRequest('Дата начала позже даты конца');
    return listEvents(ctx.db, { from, to, kind: kindParam(req) });
  }),
);

/** Встречи: неделя назад и на `days` дней вперёд (по умолчанию 14). */
router.get(
  '/meetings',
  h((req, _res, ctx) =>
    listEvents(ctx.db, {
      from: toLocalDate(addDays(new Date(), -7)),
      to: toLocalDate(addDays(new Date(), boundedInt(queryStr(req, 'days'), 14, 1, 90))),
      kind: 'meeting',
    }),
  ),
);

router.post(
  '/events',
  h((req, _res, ctx) => {
    const event = createEvent(ctx.db, parseWith(eventCreateSchema, req.body), getSettings(ctx.db).defaultReminders);
    ctx.sse.changed('event');
    return event;
  }),
);

router.get(
  '/events/:id',
  h((req, _res, ctx) => {
    const occurrenceStart = queryStr(req, 'occurrenceStart');
    const event = occurrenceStart
      ? getOccurrence(ctx.db, paramId(req), occurrenceStart)
      : getEvent(ctx.db, paramId(req));
    return or404(event, 'Событие не найдено');
  }),
);

router.patch(
  '/events/:id',
  h((req, _res, ctx) => {
    const event = or404(updateEvent(ctx.db, paramId(req), parseWith(eventUpdateSchema, req.body)), 'Событие не найдено');
    ctx.sse.changed('event');
    return event;
  }),
);

router.delete(
  '/events/:id',
  h((req, _res, ctx) => {
    const [scope, occurrenceStart] = occurrenceScope(req);
    or404(deleteEvent(ctx.db, paramId(req), scope, occurrenceStart), 'Событие не найдено');
    ctx.sse.changed('event');
    return { ok: true };
  }),
);

router.post(
  '/events/:id/restore',
  h((req, _res, ctx) => {
    or404(restoreEvent(ctx.db, paramId(req)), 'Событие не найдено');
    ctx.sse.changed('event');
    return { ok: true };
  }),
);

router.get(
  '/events/:id/links',
  h((req, _res, ctx) => links.listLinks(ctx.db, { type: 'event', id: paramId(req) })),
);

router.get(
  '/events/:id/notes',
  h((req, _res, ctx) => linkedNotes(ctx.db, 'event', paramId(req))),
);

export const eventsRouter = router;
