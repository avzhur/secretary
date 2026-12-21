import type { Request } from 'express';
import { Router } from 'express';
import { badRequest, boolParam, boundedInt, dateParam, h, or404, paramId, parseWith, queryStr } from '../lib/http';
import {
  createHabit,
  getHabit,
  listHabits,
  softDeleteHabit,
  toggleCheck,
  updateHabit,
} from '../services/habits';
import * as links from '../services/links';
import { addSession, focusMinutes, listSessions, todayPomodoroCount } from '../services/pomodoro';
import { searchAll } from '../services/search';
import { getSettings, todayLocal, updateSettings } from '../services/settings';
import { listTags } from '../services/tags';
import { emptyTrash, listTrash, purgeItem, restoreItem } from '../services/trash';
import {
  habitCheckSchema,
  habitCreateSchema,
  habitUpdateSchema,
  linkQuerySchema,
  settingsPatchSchema,
  linkSchema,
  pomodoroSessionSchema,
} from '../../shared/schemas';
import { sanitizeSettings } from '../../shared/settings';
import type { TrashType } from '../../shared/types';

const router = Router();

// --- Теги -------------------------------------------------------------------

router.get(
  '/tags',
  h((_req, _res, ctx) => listTags(ctx.db)),
);

// --- Поиск ------------------------------------------------------------------

router.get(
  '/search',
  h((req, _res, ctx) => searchAll(ctx.db, queryStr(req, 'q') ?? '', boundedInt(queryStr(req, 'limit'), 8, 1, 50))),
);

// --- Связи между объектами --------------------------------------------------

router.get(
  '/links',
  h((req, _res, ctx) => links.listLinks(ctx.db, parseWith(linkQuerySchema, req.query))),
);

router.post(
  '/links',
  h((req, _res, ctx) => {
    const { itemType, itemId, linkedType, linkedId } = parseWith(linkSchema, req.body);
    links.setLink(ctx.db, { type: itemType, id: itemId }, { type: linkedType, id: linkedId });
    ctx.sse.changed('all');
    return { ok: true };
  }),
);

router.delete(
  '/links',
  h((req, _res, ctx) => {
    const { itemType, itemId, linkedType, linkedId } = parseWith(linkSchema, req.body);
    const removed = links.removeLink(
      ctx.db,
      { type: itemType, id: itemId },
      { type: linkedType, id: linkedId },
    );
    if (removed) ctx.sse.changed('all');
    return { removed };
  }),
);

// --- Настройки --------------------------------------------------------------

router.get(
  '/settings',
  h((_req, _res, ctx) => sanitizeSettings(getSettings(ctx.db))),
);

router.patch(
  '/settings',
  h((req, _res, ctx) => {
    const settings = updateSettings(ctx.db, parseWith(settingsPatchSchema, req.body));
    ctx.sse.changed('settings');
    return sanitizeSettings(settings);
  }),
);

// --- Привычки ---------------------------------------------------------------

router.get(
  '/habits',
  h((req, _res, ctx) => listHabits(ctx.db, { includeArchived: boolParam(req, 'includeArchived') ?? false })),
);

router.post(
  '/habits',
  h((req, _res, ctx) => {
    const habit = createHabit(ctx.db, parseWith(habitCreateSchema, req.body));
    ctx.sse.changed('habit');
    return habit;
  }),
);

router.patch(
  '/habits/:id',
  h((req, _res, ctx) => {
    const habit = or404(updateHabit(ctx.db, paramId(req), parseWith(habitUpdateSchema, req.body)), 'Привычка не найдена');
    ctx.sse.changed('habit');
    return habit;
  }),
);

router.delete(
  '/habits/:id',
  h((req, _res, ctx) => {
    or404(softDeleteHabit(ctx.db, paramId(req)), 'Привычка не найдена');
    ctx.sse.changed('habit');
    return { ok: true };
  }),
);

/** Отметка за дату (по умолчанию — сегодня). */
router.post(
  '/habits/:id/check',
  h((req, _res, ctx) => {
    const id = paramId(req);
    const { date } = parseWith(habitCheckSchema, req.body ?? {});
    const checked = toggleCheck(ctx.db, id, date ?? todayLocal());
    ctx.sse.changed('habit');
    return { checked, habit: getHabit(ctx.db, id) };
  }),
);

// --- Помодоро ---------------------------------------------------------------

router.post(
  '/pomodoro/sessions',
  h((req, _res, ctx) => {
    const session = addSession(ctx.db, parseWith(pomodoroSessionSchema, req.body));
    ctx.sse.changed('pomodoro');
    return session;
  }),
);

router.get(
  '/pomodoro/sessions',
  h((req, _res, ctx) => {
    const from = dateParam(req, 'from');
    const to = dateParam(req, 'to');
    if (!from || !to) throw badRequest('Нужны параметры from и to (ГГГГ-ММ-ДД)');
    return listSessions(ctx.db, from, to);
  }),
);

router.get(
  '/pomodoro/today',
  h((req, _res, ctx) => {
    const date = dateParam(req, 'date') ?? todayLocal();
    return { date, count: todayPomodoroCount(ctx.db, date), focusMinutes: focusMinutes(ctx.db, date, date) };
  }),
);

// --- Корзина ----------------------------------------------------------------

const TRASH_TYPES: TrashType[] = ['task', 'event', 'note', 'project', 'habit'];

function trashParams(req: Request): [TrashType, string] {
  const type = req.params.type as TrashType;
  if (!TRASH_TYPES.includes(type)) throw badRequest('Некорректный тип объекта в корзине');
  return [type, paramId(req)];
}

router.get(
  '/trash',
  h((_req, _res, ctx) => listTrash(ctx.db)),
);

router.delete(
  '/trash',
  h((_req, _res, ctx) => {
    const removed = emptyTrash(ctx.db);
    if (removed > 0) ctx.sse.changed('all');
    return { removed };
  }),
);

router.post(
  '/trash/:type/:id/restore',
  h((req, _res, ctx) => {
    const [type, id] = trashParams(req);
    or404(restoreItem(ctx.db, type, id));
    ctx.sse.changed(type);
    return { ok: true };
  }),
);

router.delete(
  '/trash/:type/:id',
  h((req, _res, ctx) => {
    const [type, id] = trashParams(req);
    purgeItem(ctx.db, type, id);
    ctx.sse.changed(type);
    return { ok: true };
  }),
);

export const miscRouter = router;
