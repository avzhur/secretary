import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventItem } from '../../shared/types';
import { createTestApp, type TestApp } from './helpers';

let app: TestApp;

/** Локальное время марта 2026 → ISO */
const at = (day: number, hour: number, minute = 0): string =>
  new Date(2026, 2, day, hour, minute).toISOString();
const WEEKDAYS = 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0, 0)); // вторник, 10 марта 2026
  app = createTestApp();
});

afterEach(() => {
  app.close();
  vi.useRealTimers();
});

const create = async (input: Record<string, unknown>): Promise<EventItem> =>
  (await app.request.post('/api/events').send(input)).body as EventItem;
const list = async (query: Record<string, string>): Promise<EventItem[]> =>
  (await app.request.get('/api/events').query(query)).body;

describe('/api/events', () => {
  it('создание и список в диапазоне', async () => {
    const call = await create({ title: 'Созвон', kind: 'meeting', startAt: at(10, 15), endAt: at(10, 16), location: 'Зум', reminders: [5] });
    expect(call).toMatchObject({ title: 'Созвон', kind: 'meeting', allDay: false, location: 'Зум', reminders: [5] });
    // Напоминание по умолчанию берётся из настроек
    expect((await create({ title: 'Совещание', startAt: at(11, 10), endAt: at(11, 11) })).reminders).toEqual([10]);
    await create({ title: 'Отпуск', startAt: '2026-03-10', endAt: '2026-03-12' });

    expect((await list({ from: '2026-03-10', to: '2026-03-10' })).map((e) => e.title)).toEqual(['Отпуск', 'Созвон']);
    expect((await list({ from: '2026-03-10', to: '2026-03-10', kind: 'meeting' })).map((e) => e.title)).toEqual(['Созвон']);
    expect((await list({ from: '2026-03-10', to: '2026-03-10', kind: 'event' })).map((e) => e.title)).toEqual(['Отпуск']);
  });

  it('валидация: обязательные поля, корректные даты, диапазон', async () => {
    expect((await app.request.post('/api/events').send({ title: 'x', startAt: 'завтра' })).status).toBe(400);
    expect((await app.request.post('/api/events').send({ startAt: at(10, 15) })).status).toBe(400);
    expect((await app.request.post('/api/events').send({ title: 'x', startAt: at(10, 15), rrule: 'FREQ=HOURLY' })).status).toBe(400);
    expect((await app.request.post('/api/events').send({ title: 'x', startAt: at(10, 15), projectId: 'nope' })).status).toBe(400);
    expect((await app.request.get('/api/events')).status).toBe(400);
    expect((await app.request.get('/api/events').query({ from: '10.03.2026', to: '2026-03-12' })).status).toBe(400);
    expect((await app.request.get('/api/events').query({ from: '2026-03-12', to: '2026-03-10' })).status).toBe(400);
  });

  it('серия: повторы, правка одного повтора, отмена, удаление серии', async () => {
    const series = await create({ title: 'Стендап', startAt: at(9, 10), endAt: at(9, 10, 15), rrule: WEEKDAYS });
    expect(await list({ from: '2026-03-09', to: '2026-03-15' })).toHaveLength(5);

    // Один переносится на другое время
    const moved = await app.request
      .patch(`/api/events/${series.id}`)
      .send({ occurrenceStart: at(10, 10), scope: 'one', startAt: at(10, 16), endAt: at(10, 16, 15) });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ parentId: series.id, title: 'Стендап' });
    expect((await list({ from: '2026-03-10', to: '2026-03-10' })).map((e) => new Date(e.startAt).getHours())).toEqual([16]);
    // Исключение показывается один раз
    expect(await list({ from: '2026-03-09', to: '2026-03-15' })).toHaveLength(5);

    // Карточка конкретного повтора
    const occurrence = await app.request.get(`/api/events/${series.id}`).query({ occurrenceStart: at(10, 10) });
    expect(new Date(occurrence.body.startAt).getHours()).toBe(16);
    expect(occurrence.body.isVirtualOccurrence).toBe(false);

    // Отмена одного повтора
    const cancelled = await app.request.delete(`/api/events/${series.id}`).query({ scope: 'one', occurrenceStart: at(11, 10) });
    expect(cancelled.body).toEqual({ ok: true });
    expect(await list({ from: '2026-03-09', to: '2026-03-15' })).toHaveLength(4);
    expect((await app.request.delete(`/api/events/${series.id}`).query({ scope: 'one' })).status).toBe(400);
    expect((await app.request.delete(`/api/events/${series.id}`).query({ scope: 'many' })).status).toBe(400);

    // Вся серия — в корзину
    await app.request.delete(`/api/events/${series.id}`);
    expect(await list({ from: '2026-03-09', to: '2026-03-15' })).toEqual([]);
    expect((await app.request.get(`/api/events/${series.id}`)).status).toBe(404);
  });

  it('изменение и отметка «проведена»', async () => {
    const event = await create({ title: 'Созвон', startAt: at(10, 15), endAt: at(10, 16) });
    const patched = await app.request.patch(`/api/events/${event.id}`).send({ status: 'done', agenda: '— итоги' });
    expect(patched.body).toMatchObject({ status: 'done', agenda: '— итоги' });
    expect((await app.request.get('/api/events/nope')).status).toBe(404);
  });
});

describe('/api/meetings', () => {
  it('только встречи: неделя назад и на две недели вперёд', async () => {
    await create({ title: 'Созвон', kind: 'meeting', startAt: at(11, 15), endAt: at(11, 15, 30) });
    await create({ title: 'Йога', startAt: at(11, 19), endAt: at(11, 20) });
    await create({ title: 'Далёкая встреча', kind: 'meeting', startAt: at(28, 15), endAt: at(28, 16) });
    const meetings = await app.request.get('/api/meetings').query({ days: 14 });
    expect(meetings.body.map((e: EventItem) => e.title)).toEqual(['Созвон']);
    expect((await app.request.get('/api/meetings')).status).toBe(200);
  });
});
