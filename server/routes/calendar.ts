import { addDays } from 'date-fns';
import { Router } from 'express';
import express from 'express';
import { badRequest, dateParam, h } from '../lib/http';
import { exportIcs, importIcs } from '../services/ics';
import { getSettings, todayLocal } from '../services/settings';
import { toLocalDate } from '../../shared/recurrence';

const router = Router();

/** Выгрузка календаря: по умолчанию месяц назад и год вперёд. */
router.get(
  '/calendar/export.ics',
  h((req, res, ctx) => {
    const today = new Date(`${todayLocal()}T12:00:00`);
    const from = dateParam(req, 'from') ?? toLocalDate(addDays(today, -30));
    const to = dateParam(req, 'to') ?? toLocalDate(addDays(today, 365));
    if (from > to) throw badRequest('Дата начала позже даты конца');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="secretary.ics"');
    res.send(exportIcs(ctx.db, from, to));
  }),
);

router.post(
  '/calendar/import',
  express.text({ type: ['text/calendar', 'text/plain', 'application/octet-stream'], limit: '10mb' }),
  h((req, _res, ctx) => {
    if (typeof req.body !== 'string' || !/BEGIN:VEVENT/i.test(req.body)) {
      throw badRequest('Файл не похож на календарь iCalendar');
    }
    const { imported, skipped } = importIcs(ctx.db, req.body, getSettings(ctx.db).defaultReminders);
    if (imported > 0) ctx.sse.changed('event');
    return { imported, skipped };
  }),
);

export const calendarRouter = router;
