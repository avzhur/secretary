import { addDays, format } from 'date-fns';
import type { AppContext } from '../lib/context';
import type { DB } from '../db';
import { MONTHS_GENITIVE, WEEKDAYS_LONG, weatherInfo } from '../../shared/constants';
import { parseLocalDate, toLocalDate } from '../../shared/recurrence';
import type { EventItem, ReminderNotice, Task } from '../../shared/types';
import { listEvents } from './events';
import { getSettings } from './settings';
import { listTasks } from './tasks';
import { buildBriefing, todayPayload } from './today';
import { telegramReady, sendTelegramMessage } from './telegram';
import { getWeather } from './weather';

/** Насколько назад смотрим, чтобы доставить напоминания, пропущенные во время простоя. */
const MISSED_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Задача со сроком или блоком ещё актуальна для напоминания в течение часа после наступления. */
const TASK_GRACE_MS = 60 * 60 * 1000;

export interface DueReminder extends ReminderNotice {
  itemId: string;
  scheduledFor: string;
}

export interface NotificationDeps {
  /** Есть ли подключённые вкладки; по умолчанию проверяется SSE-хаб */
  hasClients?: boolean;
  /** Доставка в приложение; по умолчанию — broadcast события reminder */
  broadcast?: (notice: ReminderNotice) => void;
  /** Отправка в Telegram; по умолчанию — через настройки и fetch */
  sendTelegram?: (text: string) => Promise<void>;
  /** Подмена fetch для погоды и Telegram в тестах */
  fetchFn?: typeof fetch;
}

function isSent(db: DB, itemType: string, itemId: string, kind: string, scheduledFor: string): boolean {
  const row = db
    .prepare(
      'SELECT 1 AS found FROM notifications_sent WHERE item_type = ? AND item_id = ? AND kind = ? AND scheduled_for = ?',
    )
    .get(itemType, itemId, kind, scheduledFor);
  return Boolean(row);
}

function markSent(
  db: DB,
  itemType: string,
  itemId: string,
  kind: string,
  scheduledFor: string,
  sentAt: string,
): void {
  db.prepare(
    `INSERT OR IGNORE INTO notifications_sent (item_type, item_id, kind, scheduled_for, sent_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(itemType, itemId, kind, scheduledFor, sentAt);
}

/** Начало события для расчёта напоминаний: у целого дня — полночь его даты. */
function eventStartMoment(event: Pick<EventItem, 'allDay' | 'startAt'>): Date {
  if (event.allDay) {
    const start = parseLocalDate(event.startAt);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  return new Date(event.startAt);
}

function eventEndMoment(event: Pick<EventItem, 'allDay' | 'endAt'>): Date {
  if (event.allDay) {
    const end = parseLocalDate(event.endAt);
    end.setHours(23, 59, 59, 999);
    return end;
  }
  return new Date(event.endAt);
}

/** Момент события и текст напоминания для одного вхождения серии. */
function eventNotices(event: EventItem): Array<{ scheduled: Date; title: string; body: string; start: Date }> {
  const start = eventStartMoment(event);
  const place = event.location ? ` · ${event.location}` : '';
  const body = event.allDay ? `Весь день${place}` : `Начало в ${format(start, 'HH:mm')}${place}`;
  const out: Array<{ scheduled: Date; title: string; body: string; start: Date }> = [];
  for (const minutes of event.reminders) {
    // У целого дня напоминание задано временем суток (минуты от полуночи), у обычного — за N минут до начала
    const scheduled = event.allDay
      ? new Date(start.getTime() + minutes * 60_000)
      : new Date(start.getTime() - minutes * 60_000);
    out.push({ scheduled, title: event.title, body, start });
  }
  return out;
}

/** Момент задачи, о котором стоит напомнить: начало тайм-блока или срок со временем. */
function taskMoment(task: Task): { at: Date; block: boolean } | null {
  if (task.scheduledStart) {
    const at = new Date(task.scheduledStart);
    if (!Number.isNaN(at.getTime())) return { at, block: true };
  }
  if (task.dueDate && task.dueTime) {
    const [hours, minutes] = task.dueTime.split(':').map(Number);
    const day = parseLocalDate(task.dueDate);
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours ?? 0, minutes ?? 0, 0, 0);
    if (!Number.isNaN(at.getTime())) return { at, block: false };
  }
  return null;
}

function isEventRelevant(event: EventItem, now: Date): boolean {
  // Событие, которое уже закончилось, напоминать не о чем; идущее — ещё актуально
  return eventEndMoment(event).getTime() >= now.getTime();
}

/**
 * Напоминания, которые пора доставить: время наступило, оно не старше суток и запись ещё не отправлялась.
 * Пропущенные во время простоя (сервер был выключен) тоже попадают сюда, пока событие актуально.
 */
export function collectDueReminders(db: DB, now: Date): DueReminder[] {
  const nowMs = now.getTime();
  const from = nowMs - MISSED_WINDOW_MS;
  const out: DueReminder[] = [];

  const events = listEvents(db, {
    from: toLocalDate(addDays(now, -1)),
    to: toLocalDate(addDays(now, 1)),
  });
  for (const event of events) {
    if (event.status !== 'planned' || event.reminders.length === 0) continue;
    if (!isEventRelevant(event, now)) continue;
    const itemId = event.recurrenceId ?? event.id;
    for (const notice of eventNotices(event)) {
      const scheduledMs = notice.scheduled.getTime();
      if (scheduledMs > nowMs || scheduledMs < from) continue;
      const scheduledFor = notice.scheduled.toISOString();
      if (isSent(db, 'event', itemId, 'reminder', scheduledFor)) continue;
      out.push({
        type: 'event',
        id: itemId,
        itemId,
        title: notice.title,
        body: notice.body,
        at: notice.start.toISOString(),
        url: `/calendar?view=day&date=${toLocalDate(notice.start)}`,
        scheduledFor,
      });
    }
  }

  const tasks = listTasks(db, { statuses: ['todo', 'doing'] });
  for (const task of tasks) {
    const moment = taskMoment(task);
    if (!moment) continue;
    const scheduledMs = moment.at.getTime();
    if (scheduledMs > nowMs || scheduledMs < from) continue;
    if (scheduledMs < nowMs - TASK_GRACE_MS) continue;
    const scheduledFor = moment.at.toISOString();
    if (isSent(db, 'task', task.id, 'reminder', scheduledFor)) continue;
    const start = format(moment.at, 'HH:mm');
    const end = task.scheduledEnd ? `–${format(new Date(task.scheduledEnd), 'HH:mm')}` : '';
    out.push({
      type: 'task',
      id: task.id,
      itemId: task.id,
      title: task.title,
      body: moment.block ? `Тайм-блок ${start}${end}` : `Срок в ${start}`,
      at: scheduledFor,
      url: '/today',
      scheduledFor,
    });
  }

  return out.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
}

/**
 * Доставляет созревшие напоминания в приложение (SSE) и в Telegram. Запись об отправке делается,
 * только если напоминание куда-то дошло: без открытых вкладок и без Telegram оно подождёт.
 */
export async function deliverDueReminders(
  ctx: AppContext,
  now: Date,
  deps: NotificationDeps = {},
): Promise<ReminderNotice[]> {
  const db = ctx.db;
  const settings = getSettings(db);
  const telegram = settings.telegram;
  const clients = deps.hasClients ?? ctx.sse.size > 0;
  const due = collectDueReminders(db, now);
  const delivered: ReminderNotice[] = [];

  for (const item of due) {
    const notice: ReminderNotice = {
      type: item.type,
      id: item.id,
      title: item.title,
      body: item.body,
      at: item.at,
      url: item.url,
    };
    let ok = false;
    if (clients) {
      if (deps.broadcast) deps.broadcast(notice);
      else ctx.sse.broadcast('reminder', notice);
      ok = true;
    }
    const wantsTelegram =
      telegramReady(telegram) && (item.type === 'event' ? telegram.remindEvents : telegram.remindTasks);
    if (wantsTelegram) {
      try {
        const send =
          deps.sendTelegram ?? ((text: string) => sendTelegramMessage(telegram, text, deps.fetchFn));
        await send(`⏰ ${item.title}\n${item.body}`);
        ok = true;
      } catch (err) {
        // Если в приложение уже доставлено — не повторяем каждые 30 секунд из-за недоступного Telegram
        ctx.log.warn(`Не удалось отправить напоминание в Telegram: ${item.title}`, err);
      }
    }
    if (ok) {
      markSent(db, item.type, item.itemId, 'reminder', item.scheduledFor, now.toISOString());
      delivered.push(notice);
    }
  }
  return delivered;
}

export function greetingFor(hours: number, name: string): string {
  const hello = hours < 5 ? 'Доброй ночи' : hours < 12 ? 'Доброе утро' : hours < 18 ? 'Добрый день' : 'Добрый вечер';
  return name.trim() ? `${hello}, ${name.trim()}!` : `${hello}!`;
}

function longDateNow(now: Date): string {
  const weekday = WEEKDAYS_LONG[(now.getDay() + 6) % 7].toLowerCase();
  return `${weekday}, ${now.getDate()} ${MONTHS_GENITIVE[now.getMonth()]}`;
}

/** Текст утреннего брифинга: приветствие, погода (если есть город), повестка дня и просроченное. */
export async function buildBriefingText(ctx: AppContext, now: Date): Promise<string> {
  const db = ctx.db;
  const settings = getSettings(db);
  const date = toLocalDate(now);
  const payload = todayPayload(db, date);
  const lines: string[] = [`${greetingFor(now.getHours(), settings.userName)}`, longDateNow(now)];

  if (settings.city) {
    try {
      const weather = await getWeather(db, settings.city, ctx.log);
      const info = weatherInfo(weather.current.weatherCode);
      const stale = weather.stale ? ' (без сети, последние данные)' : '';
      lines.push(
        `Погода: ${settings.city.name}, ${Math.round(weather.current.temperature)}°, ${info.label.toLowerCase()}${stale}.`,
      );
    } catch (err) {
      ctx.log.warn('Погода для утреннего брифинга недоступна', err);
    }
  }

  lines.push(...buildBriefing(payload));
  return lines.join('\n');
}

/** Утренний брифинг в Telegram: один раз в день после наступления briefingTime. */
export async function maybeSendMorningBriefing(
  ctx: AppContext,
  now: Date,
  deps: NotificationDeps = {},
): Promise<boolean> {
  const db = ctx.db;
  const telegram = getSettings(db).telegram;
  if (!telegramReady(telegram) || !telegram.dailyBriefing) return false;
  const date = toLocalDate(now);
  const clock = format(now, 'HH:mm');
  if (clock < telegram.briefingTime) return false;
  const scheduledFor = `${date}T${telegram.briefingTime}`;
  if (isSent(db, 'telegram', 'briefing', 'briefing', scheduledFor)) return false;

  try {
    const text = await buildBriefingText(ctx, now);
    const send = deps.sendTelegram ?? ((message: string) => sendTelegramMessage(telegram, message, deps.fetchFn));
    await send(text);
  } catch (err) {
    ctx.log.warn('Не удалось отправить утренний брифинг в Telegram', err);
    return false;
  }
  markSent(db, 'telegram', 'briefing', 'briefing', scheduledFor, now.toISOString());
  return true;
}

/** Один такт планировщика: напоминания и утренний брифинг. */
export async function runNotificationTick(
  ctx: AppContext,
  now: Date = new Date(),
  deps: NotificationDeps = {},
): Promise<{ reminders: number; briefing: boolean }> {
  const delivered = await deliverDueReminders(ctx, now, deps);
  const briefing = await maybeSendMorningBriefing(ctx, now, deps);
  return { reminders: delivered.length, briefing };
}

