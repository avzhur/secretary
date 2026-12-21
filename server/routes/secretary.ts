import { addDays, parseISO } from 'date-fns';
import { Router } from 'express';
import { badRequest, dateParam, h, parseWith, queryStr } from '../lib/http';
import { parseRu } from '../nlp/parseRu';
import { applyAutoPlan, autoPlan } from '../services/planner';
import { listProjects } from '../services/projects';
import { quickCreate } from '../services/quickCreate';
import { buildWeekReview, weekStartOf } from '../services/review';
import { getSettings, todayLocal } from '../services/settings';
import { sendTestMessage } from '../services/telegram';
import { buildBriefing, todayPayload } from '../services/today';
import { getWeather, searchCities } from '../services/weather';
import {
  autoPlanApplySchema,
  parseSchema,
  quickCreateSchema,
  telegramTestSchema,
} from '../../shared/schemas';
import { toLocalDate } from '../../shared/recurrence';

const router = Router();

/** Данные экрана «Сегодня»: повестка дня и брифинг из 3–5 строк. */
router.get(
  '/today',
  h((req, _res, ctx) => {
    const payload = todayPayload(ctx.db, dateParam(req, 'date') ?? todayLocal());
    return { ...payload, briefing: buildBriefing(payload) };
  }),
);

router.get(
  '/weather',
  h(async (_req, _res, ctx) => {
    const { city } = getSettings(ctx.db);
    if (!city) throw badRequest('Город не выбран в настройках');
    return getWeather(ctx.db, city, ctx.log);
  }),
);

router.get(
  '/cities',
  h((req, _res, ctx) => searchCities(ctx.db, queryStr(req, 'q') ?? '')),
);

/** Разбор фразы быстрого добавления. `now` передаётся только в тестах. */
router.post(
  '/parse',
  h((req, _res, ctx) => {
    const { text, now } = parseWith(parseSchema, req.body);
    const settings = getSettings(ctx.db);
    const projects = listProjects(ctx.db);
    const draft = parseRu(text, {
      now: now ? parseISO(now) : undefined,
      workStart: settings.workStart,
      workEnd: settings.workEnd,
      projectNames: projects.map((project) => project.title),
    });
    draft.projectId = projects.find((project) => project.title === draft.projectTitle)?.id ?? null;
    return draft;
  }),
);

/** Тестовое сообщение в Telegram: токен и chat_id можно передать до сохранения настроек. */
router.post(
  '/telegram/test',
  h(async (req, _res, ctx) => {
    const input = parseWith(telegramTestSchema, req.body ?? {});
    await sendTestMessage(ctx.db, input);
    return { ok: true };
  }),
);

router.post(
  '/quick-create',
  h((req, _res, ctx) => {
    const result = quickCreate(ctx.db, parseWith(quickCreateSchema, req.body));
    ctx.sse.changed(result.type);
    return result;
  }),
);

/** Обзор недели, к которой относится `date`. */
router.get(
  '/review',
  h((req, _res, ctx) => buildWeekReview(ctx.db, weekStartOf(dateParam(req, 'date') ?? todayLocal()))),
);

/** Предпросмотр авторасписания; по умолчанию — неделя, начиная с понедельника текущей недели. */
router.get(
  '/planner/preview',
  h((req, _res, ctx) => {
    const from = dateParam(req, 'from') ?? weekStartOf(todayLocal());
    const to = dateParam(req, 'to') ?? toLocalDate(addDays(parseISO(`${from}T12:00:00`), 6));
    return autoPlan(ctx.db, from, to);
  }),
);

router.post(
  '/planner/apply',
  h((req, _res, ctx) => {
    const tasks = applyAutoPlan(ctx.db, parseWith(autoPlanApplySchema, req.body).items);
    ctx.sse.changed('task');
    return { applied: tasks.length };
  }),
);

export const secretaryRouter = router;
