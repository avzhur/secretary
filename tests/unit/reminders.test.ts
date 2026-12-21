import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMemoryDatabase, type DB } from '../../server/db';
import type { AppContext } from '../../server/lib/context';
import { silentLogger } from '../../server/lib/logger';
import { createEvent } from '../../server/services/events';
import {
  buildBriefingText,
  collectDueReminders,
  deliverDueReminders,
  maybeSendMorningBriefing,
  runNotificationTick,
} from '../../server/services/reminders';
import { updateSettings } from '../../server/services/settings';
import { completeTask, createTask } from '../../server/services/tasks';
import type { ReminderNotice } from '../../shared/types';

let db: DB;

/** Локальное время 10 марта 2026 */
const at = (hours: number, minutes = 0, day = 10): Date => new Date(2026, 2, day, hours, minutes, 0, 0);

function makeCtx(options: { clients?: number; delivered?: ReminderNotice[] } = {}): AppContext {
  const delivered = options.delivered ?? [];
  const clients = options.clients ?? 1;
  return {
    db,
    root: process.cwd(),
    dataDir: '',
    isDev: true,
    schemaVersion: 2,
    sse: {
      add: () => 0,
      broadcast: (event, data) => {
        if (event === 'reminder') delivered.push(data as ReminderNotice);
      },
      changed: () => undefined,
      get size() {
        return clients;
      },
    },
    log: silentLogger,
  };
}

beforeEach(() => {
  db = openMemoryDatabase();
});

afterEach(() => {
  db?.close();
});

describe('напоминания о событиях', () => {
  it('срабатывает за указанное число минут и содержит время начала', () => {
    const event = createEvent(
      db,
      { title: 'Созвон', kind: 'meeting', startAt: at(15).toISOString(), endAt: at(16).toISOString(), location: 'Зум' },
      [10],
    );
    expect(collectDueReminders(db, at(14, 49))).toEqual([]);
    const due = collectDueReminders(db, at(14, 50));
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({
      type: 'event',
      id: event.id,
      title: 'Созвон',
      at: at(15).toISOString(),
      url: '/calendar?view=day&date=2026-03-10',
    });
    expect(due[0].body).toBe('Начало в 15:00 · Зум');
    expect(due[0].scheduledFor).toBe(at(14, 50).toISOString());
  });

  it('несколько напоминаний одного события срабатывают по очереди', () => {
    createEvent(db, { title: 'Планёрка', startAt: at(15).toISOString(), endAt: at(16).toISOString() }, [10, 60]);
    expect(collectDueReminders(db, at(13, 59))).toEqual([]);
    expect(collectDueReminders(db, at(14, 0)).map((r) => r.scheduledFor)).toEqual([at(14, 0).toISOString()]);
    const ctx = makeCtx();
    return (async () => {
      const first = await deliverDueReminders(ctx, at(14, 0));
      expect(first).toHaveLength(1);
      expect(await deliverDueReminders(ctx, at(14, 5))).toEqual([]);
      expect(collectDueReminders(db, at(14, 50)).map((r) => r.scheduledFor)).toEqual([at(14, 50).toISOString()]);
      const second = await deliverDueReminders(ctx, at(14, 50));
      expect(second).toHaveLength(1);
      expect(await deliverDueReminders(ctx, at(14, 51))).toEqual([]);
    })();
  });

  it('пропущенное во время простоя напоминание доставляется, пока событие идёт, но не после его конца', () => {
    createEvent(db, { title: 'Встреча', startAt: at(15).toISOString(), endAt: at(16).toISOString() }, [10]);
    // Сервер запустился после начала события — событие ещё идёт
    expect(collectDueReminders(db, at(15, 20))).toHaveLength(1);
    // Событие уже закончилось — напоминать поздно
    expect(collectDueReminders(db, at(16, 1))).toEqual([]);
  });

  it('напоминание старше суток не доставляется', () => {
    createEvent(db, { title: 'Давнее', startAt: at(15, 0, 9).toISOString(), endAt: at(16, 0, 9).toISOString() }, [10]);
    expect(collectDueReminders(db, at(12, 0, 10))).toEqual([]);
  });

  it('событие на весь день напоминает по времени суток из настроек', () => {
    createEvent(db, { title: 'Отпуск', allDay: true, startAt: '2026-03-10', endAt: '2026-03-10' }, [540]);
    expect(collectDueReminders(db, at(8, 59))).toEqual([]);
    const due = collectDueReminders(db, at(9, 0));
    expect(due).toHaveLength(1);
    expect(due[0].body).toMatch(/^Весь день/);
    expect(due[0].at).toBe(at(0, 0).toISOString());
  });

  it('повторы серии напоминают отдельно для каждого вхождения', () => {
    createEvent(
      db,
      {
        title: 'Зарядка',
        startAt: at(9).toISOString(),
        endAt: at(10).toISOString(),
        rrule: 'FREQ=DAILY;INTERVAL=1',
      },
      [10],
    );
    expect(collectDueReminders(db, at(8, 50)).map((r) => r.scheduledFor)).toEqual([at(8, 50).toISOString()]);
    const tomorrow = collectDueReminders(db, at(8, 50, 11));
    expect(tomorrow).toHaveLength(1);
    expect(tomorrow[0].id).not.toBe(collectDueReminders(db, at(8, 50))[0].id);
  });
});

describe('доставка напоминаний', () => {
  it('рассылает вкладкам через SSE и не повторяет одно и то же напоминание', async () => {
    createEvent(db, { title: 'Созвон', startAt: at(15).toISOString(), endAt: at(16).toISOString() }, [10]);
    const delivered: ReminderNotice[] = [];
    const ctx = makeCtx({ delivered });
    const first = await deliverDueReminders(ctx, at(14, 50));
    expect(first).toHaveLength(1);
    expect(delivered).toEqual([first[0]]);
    // Повторный такт через 30 секунд не шлёт дубль
    expect(await deliverDueReminders(ctx, at(14, 50))).toEqual([]);
    expect(delivered).toHaveLength(1);
  });

  it('без открытых вкладок и без Telegram напоминание ждёт, а не сгорает', async () => {
    createEvent(db, { title: 'Созвон', startAt: at(15).toISOString(), endAt: at(16).toISOString() }, [10]);
    const delivered: ReminderNotice[] = [];
    const offline = makeCtx({ clients: 0, delivered });
    expect(await deliverDueReminders(offline, at(14, 50))).toEqual([]);
    expect(delivered).toEqual([]);
    // Когда вкладка открылась, напоминание ещё в силе и доставляется
    const online = makeCtx({ clients: 1, delivered });
    expect(await deliverDueReminders(online, at(15, 5))).toHaveLength(1);
    expect(delivered).toHaveLength(1);
  });

  it('задача со сроком и временем напоминает в срок; без клиентов не доставляется', async () => {
    const task = createTask(db, { title: 'Отчёт', dueDate: '2026-03-10', dueTime: '14:00' });
    expect(collectDueReminders(db, at(13, 59))).toEqual([]);
    const due = collectDueReminders(db, at(14, 0));
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ type: 'task', id: task.id, title: 'Отчёт', url: '/today' });
    expect(due[0].body).toBe('Срок в 14:00');

    const ctx = makeCtx();
    expect(await deliverDueReminders(ctx, at(14, 0))).toHaveLength(1);
    expect(await deliverDueReminders(ctx, at(14, 0))).toEqual([]);
    // Напоминание старше часа после наступления срока не шлётся
    expect(collectDueReminders(db, at(15, 1))).toEqual([]);
  });

  it('задача с тайм-блоком напоминает о начале блока; выполненная — нет', async () => {
    const block = createTask(db, {
      title: 'Писать код',
      scheduledStart: at(10).toISOString(),
      scheduledEnd: at(11, 30).toISOString(),
      projectId: null,
    });
    const done = createTask(db, { title: 'Готово', dueDate: '2026-03-10', dueTime: '10:00' });
    completeTask(db, done.id);
    const due = collectDueReminders(db, at(10, 0));
    expect(due).toHaveLength(1);
    expect(due[0].id).toBe(block.id);
    expect(due[0].body).toBe('Тайм-блок 10:00–11:30');
  });

  it('Telegram получает напоминание о событии и задаче по флагам настроек', async () => {
    updateSettings(db, {
      telegram: {
        enabled: true,
        botToken: '123:abc',
        chatId: '42',
        remindEvents: true,
        remindTasks: false,
      },
    });
    createEvent(db, { title: 'Созвон', startAt: at(15).toISOString(), endAt: at(16).toISOString() }, [10]);
    createTask(db, { title: 'Отчёт', dueDate: '2026-03-10', dueTime: '14:00' });
    const sendTelegram = vi.fn(async (_text: string) => undefined);
    const ctx = makeCtx({ clients: 0 });
    const result = await deliverDueReminders(ctx, at(14, 50), { sendTelegram });
    expect(result).toHaveLength(1); // событие ушло в Telegram
    // Задача: Telegram выключен для задач, а вкладок нет — ждёт
    expect(sendTelegram).toHaveBeenCalledTimes(1);
    expect(sendTelegram.mock.calls[0][0]).toBe('⏰ Созвон\nНачало в 15:00');
    expect(collectDueReminders(db, at(14, 55)).map((r) => r.type)).toEqual(['task']);
  });

  it('ошибка Telegram не мешает доставке в приложение и не зацикливает повторы', async () => {
    updateSettings(db, { telegram: { enabled: true, botToken: '123:abc', chatId: '42', remindEvents: true } });
    createEvent(db, { title: 'Созвон', startAt: at(15).toISOString(), endAt: at(16).toISOString() }, [10]);
    const delivered: ReminderNotice[] = [];
    const sendTelegram = vi.fn(async () => {
      throw new Error('сеть недоступна');
    });
    const ctx = makeCtx({ delivered });
    expect(await deliverDueReminders(ctx, at(14, 50), { sendTelegram })).toHaveLength(1);
    expect(delivered).toHaveLength(1);
    expect(await deliverDueReminders(ctx, at(14, 50), { sendTelegram })).toEqual([]);
    expect(sendTelegram).toHaveBeenCalledTimes(1);
  });

  it('если Telegram — единственный канал и он недоступен, напоминание не помечается отправленным', async () => {
    updateSettings(db, { telegram: { enabled: true, botToken: '123:abc', chatId: '42', remindEvents: true } });
    createEvent(db, { title: 'Созвон', startAt: at(15).toISOString(), endAt: at(16).toISOString() }, [10]);
    const ctx = makeCtx({ clients: 0 });
    const failing = vi.fn(async () => {
      throw new Error('сеть недоступна');
    });
    expect(await deliverDueReminders(ctx, at(14, 50), { sendTelegram: failing })).toEqual([]);
    expect(collectDueReminders(db, at(14, 51))).toHaveLength(1);
    const working = vi.fn(async (_text: string) => undefined);
    expect(await deliverDueReminders(ctx, at(14, 51), { sendTelegram: working })).toHaveLength(1);
    expect(await deliverDueReminders(ctx, at(14, 51), { sendTelegram: working })).toEqual([]);
  });
});

describe('утренний брифинг в Telegram', () => {
  beforeEach(() => {
    updateSettings(db, {
      userName: 'Алексей',
      telegram: { enabled: true, botToken: '123:abc', chatId: '42', dailyBriefing: true, briefingTime: '07:30' },
    });
  });

  it('до времени брифинга не отправляется, после — один раз в день', async () => {
    createTask(db, { title: 'Отчёт', dueDate: '2026-03-10' });
    const sendTelegram = vi.fn(async (_text: string) => undefined);
    const ctx = makeCtx({ clients: 0 });
    expect(await maybeSendMorningBriefing(ctx, at(7, 29), { sendTelegram })).toBe(false);
    expect(await maybeSendMorningBriefing(ctx, at(7, 30), { sendTelegram })).toBe(true);
    expect(sendTelegram).toHaveBeenCalledTimes(1);
    const text = sendTelegram.mock.calls[0][0];
    expect(text).toContain('Доброе утро, Алексей!');
    expect(text).toContain('На сегодня 1 задача.');
    // Повторный запуск в тот же день и в конце дня — не шлёт дубль
    expect(await maybeSendMorningBriefing(ctx, at(7, 31), { sendTelegram })).toBe(false);
    expect(await maybeSendMorningBriefing(ctx, at(23, 0), { sendTelegram })).toBe(false);
    // На следующий день — новый брифинг
    expect(await maybeSendMorningBriefing(ctx, at(7, 30, 11), { sendTelegram })).toBe(true);
    expect(sendTelegram).toHaveBeenCalledTimes(2);
  });

  it('выключенный брифинг и ошибка отправки не помечают день отправленным', async () => {
    updateSettings(db, { telegram: { dailyBriefing: false } });
    const sendTelegram = vi.fn(async (_text: string) => undefined);
    const ctx = makeCtx({ clients: 0 });
    expect(await maybeSendMorningBriefing(ctx, at(8, 0), { sendTelegram })).toBe(false);
    expect(sendTelegram).not.toHaveBeenCalled();

    updateSettings(db, { telegram: { dailyBriefing: true } });
    const failing = vi.fn(async () => {
      throw new Error('сеть');
    });
    expect(await maybeSendMorningBriefing(ctx, at(8, 0), { sendTelegram: failing })).toBe(false);
    expect(await maybeSendMorningBriefing(ctx, at(8, 1), { sendTelegram })).toBe(true);
    expect(sendTelegram).toHaveBeenCalledTimes(1);
  });

  it('текст брифинга включает приветствие, дату, повестку и не требует сети без города', async () => {
    const text = await buildBriefingText(makeCtx({ clients: 0 }), at(9, 0));
    const lines = text.split('\n');
    expect(lines[0]).toBe('Доброе утро, Алексей!');
    expect(lines[1]).toBe('вторник, 10 марта');
    expect(lines.some((line) => line.startsWith('Погода:'))).toBe(false);
    expect(lines).toContain('Сегодня встреч нет — время для своих задач.');
  });

  it('такт планировщика доставляет напоминания и брифинг вместе', async () => {
    createEvent(db, { title: 'Созвон', startAt: at(15).toISOString(), endAt: at(16).toISOString() }, [10]);
    const sendTelegram = vi.fn(async (_text: string) => undefined);
    const delivered: ReminderNotice[] = [];
    const ctx = makeCtx({ delivered });
    const result = await runNotificationTick(ctx, at(14, 50), { sendTelegram });
    expect(result).toEqual({ reminders: 1, briefing: true });
    expect(sendTelegram).toHaveBeenCalledTimes(2);
  });
});
