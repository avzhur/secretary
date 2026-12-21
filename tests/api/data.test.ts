import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventItem, Task } from '../../shared/types';
import { createTestApp, type TestApp } from './helpers';

let app: TestApp;

/** Локальное время марта 2026 → ISO */
const at = (day: number, hour: number, minute = 0): string =>
  new Date(2026, 2, day, hour, minute).toISOString();
/** UTC-штамп iCalendar для локального момента: 20260311T070000Z */
const stamp = (day: number, hour: number, minute = 0): string =>
  at(day, hour, minute).replace(/[-:]/g, '').replace('.000', '');

const SAMPLE = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Test//Test//RU',
  'BEGIN:VEVENT',
  'UID:1@test',
  'DTSTAMP:20260301T000000Z',
  'DTSTART;TZID=Europe/Moscow:20260312T100000',
  'DTEND:20260312T110000Z',
  'SUMMARY:Совещание\\, часть 1',
  'DESCRIPTION:Первая строка\\nВторая',
  'LOCATION:Кабинет 3',
  'BEGIN:VALARM',
  'TRIGGER:-PT10M',
  'ACTION:DISPLAY',
  'END:VALARM',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:2@test',
  'DTSTART;VALUE=DATE:20260313',
  'DTEND;VALUE=DATE:20260315',
  'SUMMARY:Выходной',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:3@test',
  'DTSTART:20260316T090000Z',
  'RRULE:FREQ=WEEKLY;BYDAY=MO',
  'SUMMARY:Планёрка',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:3@test',
  'RECURRENCE-ID:20260316T090000Z',
  'DTSTART:20260317T090000Z',
  'SUMMARY:Планёрка перенесена',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0, 0)); // вторник, 10 марта 2026
  app = createTestApp();
});

afterEach(() => {
  app.close();
  vi.useRealTimers();
});

const importIcs = (text: string, target: TestApp = app) =>
  target.request.post('/api/calendar/import').set('Content-Type', 'text/calendar').send(text);

describe('/api/calendar', () => {
  it('экспорт в iCalendar', async () => {
    await app.request.post('/api/events').send({ title: 'Созвон', kind: 'meeting', startAt: at(11, 10), endAt: at(11, 11), reminders: [10] });
    await app.request.post('/api/events').send({ title: 'Выходной', startAt: '2026-03-12', endAt: '2026-03-12' });
    await app.request.post('/api/events').send({
      title: `Длинное название ${'очень '.repeat(40)}`,
      startAt: at(9, 9),
      endAt: at(9, 9, 30),
      rrule: 'FREQ=DAILY;INTERVAL=1',
    });

    const res = await app.request.get('/api/calendar/export.ics').query({ from: '2026-03-10', to: '2026-03-12' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.headers['content-disposition']).toContain('secretary.ics');
    const text = res.text as string;

    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    // Встреча, событие на весь день и три повтора ежедневной серии (10, 11 и 12 марта)
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(5);
    expect(text).toContain(`DTSTART:${stamp(11, 10)}`);
    expect(text).toContain(`DTEND:${stamp(11, 11)}`);
    expect(text).toContain('DTSTART;VALUE=DATE:20260312');
    // Конец события на весь день исключающий
    expect(text).toContain('DTEND;VALUE=DATE:20260313');
    expect(text).toContain('SUMMARY:Созвон');
    expect(text).toContain('TRIGGER:-PT10M');
    // Ни одна строка не длиннее 75 октетов — как требует RFC 5545
    const lines = text.split('\r\n');
    expect(lines.filter((line) => line.length > 0).every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    // Свёрнутая строка разворачивается в исходное название
    const first = lines.findIndex((line) => line.startsWith('SUMMARY:Длинное'));
    let summary = lines[first];
    for (let i = first + 1; lines[i]?.startsWith(' '); i++) summary += lines[i].slice(1);
    expect(summary).toBe(`SUMMARY:Длинное название ${'очень '.repeat(40)}`.trim());
  });

  it('импорт: пояса, весь день, повторы; дубли и исключения пропускаются', async () => {
    const first = await importIcs(SAMPLE);
    expect(first.body).toEqual({ imported: 3, skipped: 1 });

    const week = (await app.request.get('/api/events').query({ from: '2026-03-12', to: '2026-03-17' })).body as EventItem[];
    const meeting = week.find((e) => e.title === 'Совещание, часть 1')!;
    // 10:00 по Москве — 07:00 UTC, независимо от пояса этого компьютера
    expect([meeting.startAt, meeting.endAt]).toEqual(['2026-03-12T07:00:00.000Z', '2026-03-12T11:00:00.000Z']);
    expect([meeting.description, meeting.location]).toEqual(['Первая строка\nВторая', 'Кабинет 3']);
    // Двухдневное событие на весь день: конец в файле исключающий
    const dayOff = week.find((e) => e.title === 'Выходной')!;
    expect([dayOff.allDay, dayOff.startAt, dayOff.endAt]).toEqual([true, '2026-03-13', '2026-03-14']);
    const series = week.find((e) => e.title === 'Планёрка')!;
    // Правило приводится к канонической записи нашей модели
    expect(series.rrule).toBe('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO');
    // Исключение серии не импортируется отдельным событием
    expect(week.some((e) => e.title.includes('перенесена'))).toBe(false);

    // Повторный импорт того же файла ничего не дублирует
    expect((await importIcs(SAMPLE)).body).toEqual({ imported: 0, skipped: 4 });
  });

  it('экспорт → импорт в пустую базу сохраняет все события', async () => {
    await app.request.post('/api/events').send({ title: 'Созвон', startAt: at(10, 15), endAt: at(10, 16) });
    await app.request.post('/api/events').send({ title: 'Отпуск', startAt: '2026-03-11', endAt: '2026-03-13' });
    const exported = (await app.request.get('/api/calendar/export.ics').query({ from: '2026-03-10', to: '2026-03-14' })).text as string;
    const eventCount = (exported.match(/BEGIN:VEVENT/g) ?? []).length;
    expect(eventCount).toBe(2);

    const fresh = createTestApp();
    try {
      expect((await importIcs(exported, fresh)).body).toEqual({ imported: eventCount, skipped: 0 });
      const restored = (await fresh.request.get('/api/events').query({ from: '2026-03-10', to: '2026-03-14' })).body as EventItem[];
      expect(restored.map((e) => [e.title, e.allDay]).sort()).toEqual([
        ['Отпуск', true],
        ['Созвон', false],
      ]);
      expect(restored.find((e) => e.title === 'Созвон')!.startAt).toBe(at(10, 15));
    } finally {
      fresh.close();
    }
  });

  it('не календарь — 400; даты по умолчанию — месяц назад и год вперёд', async () => {
    const bad = await importIcs('hello, это не календарь');
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toContain('iCalendar');
    // JSON вместо текста календаря не похож на календарь
    expect((await app.request.post('/api/calendar/import').send({ a: 1 })).status).toBe(400);
    expect((await app.request.get('/api/calendar/export.ics')).status).toBe(200);
    expect((await app.request.get('/api/calendar/export.ics').query({ from: '2026-05-01', to: '2026-01-01' })).status).toBe(400);
  });
});

describe('/api/backup', () => {
  it('копия базы, список, повтор за ту же минуту', async () => {
    const created = await app.request.post('/api/backup');
    expect(created.body.name).toBe('secretary-20260310-1200.db');
    const file = path.join(app.dataDir, 'backups', created.body.name);
    expect(existsSync(file)).toBe(true);
    expect((await app.request.get('/api/backup')).body).toEqual([
      { name: 'secretary-20260310-1200.db', size: expect.any(Number), date: '2026-03-10' },
    ]);
    expect((await app.request.get('/api/backup')).body[0].size).toBeGreaterThan(0);
    // Повтор за ту же минуту не создаёт второй файл
    expect((await app.request.post('/api/backup')).body.name).toBe('secretary-20260310-1200.db');
    expect((await app.request.get('/api/backup')).body).toHaveLength(1);
  });

  it('экспорт JSON содержит данные, но не секреты', async () => {
    await app.request.patch('/api/settings').send({ userName: 'Алексей', llm: { apiKey: 'sk-secret-value' } });
    await app.request.post('/api/projects').send({ title: 'Работа' });
    await app.request.post('/api/tasks').send({ title: 'Отчёт' });

    const res = await app.request.get('/api/backup/export');
    expect(res.headers['content-disposition']).toContain('secretary-backup.json');
    const payload = JSON.parse(res.text);
    expect(payload.version).toBe(1);
    expect(payload.data.tasks.map((t: Task) => t.title)).toEqual(['Отчёт']);
    expect(payload.data.projects.map((p: { title: string }) => p.title)).toEqual(['Работа']);
    const settings = JSON.parse(payload.data.settings[0].value);
    expect(settings.userName).toBe('Алексей');
    expect(settings.llm.apiKey).toBeUndefined();
    expect(res.text).not.toContain('sk-secret');
  });

  it('импорт заменяет данные и предварительно делает копию', async () => {
    await app.request.post('/api/tasks').send({ title: 'Старая' });
    const exported = JSON.parse((await app.request.get('/api/backup/export')).text);
    await app.request.post('/api/tasks').send({ title: 'Лишняя' });

    const imported = await app.request.post('/api/backup/import').send(exported);
    expect(imported.status).toBe(200);
    expect(imported.body.counts.tasks).toBe(1);
    expect(imported.body.backup).toBe('secretary-20260310-1200.db');
    expect((await app.request.get('/api/tasks')).body.map((t: Task) => t.title)).toEqual(['Старая']);

    // Некорректный файл отбивается до изменения базы
    const broken = await app.request
      .post('/api/backup/import')
      .send({ version: 1, exportedAt: new Date().toISOString(), data: { tasks: 'не список' } });
    expect(broken.status).toBe(400);
    expect((await app.request.get('/api/tasks')).body.map((t: Task) => t.title)).toEqual(['Старая']);
    expect(
      (await app.request.post('/api/backup/import').send({ version: 1, exportedAt: 'сегодня', data: {} })).status,
    ).toBe(400);
  });
});
