import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMemoryDatabase, type DB } from '../../server/db';
import { toLocalDate } from '../../shared/recurrence';
import type { EventCreateInput } from '../../shared/schemas';
import {
  createEvent,
  deleteEvent,
  findEventsByTitle,
  getEvent,
  listEvents,
  restoreEvent,
  updateEvent,
} from '../../server/services/events';

let db: DB;

/** Локальное время → ISO */
const at = (day: number, hour: number, minute = 0, month = 3): string =>
  new Date(2026, month - 1, day, hour, minute).toISOString();
const dayOf = (iso: string): string => toLocalDate(new Date(iso));
const WEEKDAYS = 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0, 0)); // вторник, 10 марта 2026
  db = openMemoryDatabase();
});

afterEach(() => {
  db?.close();
  vi.useRealTimers();
});

/** Создаёт событие с напоминанием по умолчанию «за 10 минут». */
const make = (input: EventCreateInput, reminders = [10]) => createEvent(db, input, reminders);
const standup = () =>
  make({ title: 'Стендап', startAt: at(9, 10), endAt: at(9, 10, 15), rrule: WEEKDAYS }, []);
const week = () => listEvents(db, { from: '2026-03-09', to: '2026-03-15' });

describe('createEvent', () => {
  it('обычное событие: тип, напоминания, конец раньше начала → час', () => {
    const event = make({ title: 'Встреча', kind: 'meeting', startAt: at(10, 15), endAt: at(10, 14) });
    expect(event.kind).toBe('meeting');
    expect(event.reminders).toEqual([10]);
    expect(new Date(event.startAt).getHours()).toBe(15);
    expect((new Date(event.endAt).getTime() - new Date(event.startAt).getTime()) / 60000).toBe(60);
    expect(event.isVirtualOccurrence).toBe(false);
    expect(event.recurrenceId).toBeNull();
  });

  it('событие на весь день задаётся датами и напоминает в 9:00', () => {
    const event = make({ title: 'Отпуск', startAt: '2026-03-10', endAt: '2026-03-12' });
    expect(event.allDay).toBe(true);
    expect(event.startAt).toBe('2026-03-10');
    expect(event.endAt).toBe('2026-03-12');
    expect(event.reminders).toEqual([540]);
    // Многодневное событие видно в каждый его день
    expect(listEvents(db, { from: '2026-03-11', to: '2026-03-11' }).map((e) => e.title)).toEqual(['Отпуск']);
  });

  it('участники, место, повестка и теги сохраняются', () => {
    const event = make({
      title: 'Созвон',
      startAt: at(10, 15),
      endAt: at(10, 16),
      location: 'Переговорка 3',
      agenda: '— итоги\n— план',
      participants: [{ name: 'Иван', role: 'тимлид' }],
      tags: ['работа'],
    });
    expect(event.location).toBe('Переговорка 3');
    expect(event.agenda).toBe('— итоги\n— план');
    expect(event.participants).toEqual([{ name: 'Иван', role: 'тимлид' }]);
    expect(event.tags.map((t) => t.name)).toEqual(['работа']);
  });

  it('некорректное правило повторения отклоняется', () => {
    expect(() => make({ title: 'a', startAt: at(10, 15), endAt: at(10, 16), rrule: 'FREQ=HOURLY' })).toThrow();
  });
});

describe('listEvents', () => {
  it('в диапазон попадают только события этого диапазона', () => {
    make({ title: 'позавчера', startAt: at(8, 15), endAt: at(8, 16) });
    make({ title: 'сегодня', startAt: at(10, 15), endAt: at(10, 16) });
    make({ title: 'завтра', startAt: at(11, 15), endAt: at(11, 16) });
    expect(listEvents(db, { from: '2026-03-10', to: '2026-03-10' }).map((e) => e.title)).toEqual(['сегодня']);
  });

  it('отменённые не показываются', () => {
    make({ title: 'a', startAt: at(10, 15), endAt: at(10, 16), status: 'cancelled' });
    expect(listEvents(db, { from: '2026-03-10', to: '2026-03-10' })).toEqual([]);
  });

  it('фильтр по типу не пропускает повторы серий другого типа', () => {
    make({ title: 'Зарядка', startAt: at(9, 8), endAt: at(9, 8, 30), rrule: 'FREQ=DAILY;INTERVAL=1' });
    make({ title: 'Созвон', kind: 'meeting', startAt: at(10, 15), endAt: at(10, 16) });
    const range = { from: '2026-03-09', to: '2026-03-11' };
    expect(listEvents(db, { ...range, kind: 'meeting' }).map((e) => e.title)).toEqual(['Созвон']);
    expect(listEvents(db, { ...range, kind: 'event' }).map((e) => e.title)).toEqual([
      'Зарядка',
      'Зарядка',
      'Зарядка',
    ]);
  });

  it('серия разворачивается по повторам', () => {
    const series = standup();
    const list = week();
    expect(list).toHaveLength(5);
    expect(list.every((e) => e.id === series.id && e.isVirtualOccurrence)).toBe(true);
    expect(list.map((e) => dayOf(e.startAt))).toEqual([
      '2026-03-09',
      '2026-03-10',
      '2026-03-11',
      '2026-03-12',
      '2026-03-13',
    ]);
    expect(list[1].recurrenceId).toBe(`${series.id}@${at(10, 10)}`);
    expect(new Date(list[3].startAt).getDay()).toBe(4); // четверг
  });

  it('серия на весь день', () => {
    make({ title: 'Лекарство', startAt: '2026-03-10', endAt: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    const list = listEvents(db, { from: '2026-03-12', to: '2026-03-13' });
    expect(list.map((e) => e.startAt)).toEqual(['2026-03-12', '2026-03-13']);
    expect(list.every((e) => e.allDay)).toBe(true);
  });
});

describe('правка серии', () => {
  it('перенос одного повтора создаёт исключение и не трогает остальные', () => {
    const series = standup();
    const moved = updateEvent(db, series.id, {
      occurrenceStart: at(10, 10),
      scope: 'one',
      startAt: at(10, 16),
      endAt: at(10, 16, 15),
    })!;
    expect(moved.id).not.toBe(series.id);
    expect(moved.parentId).toBe(series.id);
    expect(moved.originalStart).toBe(at(10, 10));
    expect(moved.title).toBe('Стендап');

    const list = week();
    expect(list).toHaveLength(5);
    const tuesday = list.find((e) => dayOf(e.startAt) === '2026-03-10')!;
    expect(tuesday.id).toBe(moved.id);
    expect(new Date(tuesday.startAt).getHours()).toBe(16);
    // Сама серия не изменилась
    expect(getEvent(db, series.id)!.rrule).toBe(WEEKDAYS);
  });

  it('повторное изменение того же повтора правит то же исключение', () => {
    const series = standup();
    const first = updateEvent(db, series.id, { occurrenceStart: at(10, 10), scope: 'one', startAt: at(10, 16) })!;
    const second = updateEvent(db, series.id, {
      occurrenceStart: at(10, 10),
      scope: 'one',
      title: 'Стендап — перенос',
    })!;
    expect(second.id).toBe(first.id);
    expect(new Date(second.startAt).getHours()).toBe(16);
    expect(second.title).toBe('Стендап — перенос');
    expect(week()).toHaveLength(5);
  });

  it('исключение показывается один раз — своим временем', () => {
    const series = standup();
    updateEvent(db, series.id, { occurrenceStart: at(10, 10), scope: 'one', startAt: at(10, 16) });
    const list = week();
    expect(list).toHaveLength(5);
    expect(new Set(list.map((e) => `${e.recurrenceId ?? e.id}`)).size).toBe(5);
    expect(list.filter((e) => !e.isVirtualOccurrence)).toHaveLength(1);
  });

  it('исключение, перенесённое из другого повтора, попадает в диапазон', () => {
    const series = standup();
    // Стендап следующего понедельника перенесён на четверг этой недели
    updateEvent(db, series.id, { occurrenceStart: at(16, 10), scope: 'one', startAt: at(12, 17), endAt: at(12, 17, 15) });
    const list = week();
    expect(list.map((e) => `${dayOf(e.startAt)} ${new Date(e.startAt).getHours()}:${new Date(e.startAt).getMinutes()}`)).toEqual([
      '2026-03-09 10:0',
      '2026-03-10 10:0',
      '2026-03-11 10:0',
      '2026-03-12 10:0',
      '2026-03-12 17:0',
      '2026-03-13 10:0',
    ]);
  });

  it('исключение, перенесённое за пределы диапазона, из него исчезает', () => {
    const series = standup();
    updateEvent(db, series.id, { occurrenceStart: at(10, 10), scope: 'one', startAt: at(16, 10) });
    expect(week().map((e) => dayOf(e.startAt))).toEqual(['2026-03-09', '2026-03-11', '2026-03-12', '2026-03-13']);
    // …и появляется в следующей неделе
    const next = listEvents(db, { from: '2026-03-16', to: '2026-03-20' });
    expect(next.filter((e) => dayOf(e.startAt) === '2026-03-16')).toHaveLength(2);
  });

  it('правка всей серии меняет каждый повтор', () => {
    const series = standup();
    updateEvent(db, series.id, { title: 'Дейли', scope: 'all' });
    expect(week().every((e) => e.title === 'Дейли')).toBe(true);
  });

  it('отмена одного повтора убирает только его', () => {
    const series = standup();
    expect(deleteEvent(db, series.id, 'one', at(11, 10))).toBe(true);
    expect(week().map((e) => dayOf(e.startAt))).toEqual(['2026-03-09', '2026-03-10', '2026-03-12', '2026-03-13']);
    // Повторный вызов на том же повторе ничего не ломает
    expect(deleteEvent(db, series.id, 'one', at(11, 10))).toBe(true);
    expect(week()).toHaveLength(4);
  });
});

describe('удаление и восстановление', () => {
  it('серия удаляется вместе с исключениями и восстанавливается', () => {
    const series = standup();
    updateEvent(db, series.id, { occurrenceStart: at(10, 10), scope: 'one', startAt: at(10, 16) });
    expect(deleteEvent(db, series.id)).toBe(true);
    expect(getEvent(db, series.id)).toBeNull();
    expect(week()).toEqual([]);

    expect(restoreEvent(db, series.id)).toBe(true);
    const list = week();
    expect(list).toHaveLength(5);
    expect(new Date(list.find((e) => dayOf(e.startAt) === '2026-03-10')!.startAt).getHours()).toBe(16);
  });

  it('несуществующее событие не удаляется', () => {
    expect(deleteEvent(db, 'nope')).toBe(false);
    expect(updateEvent(db, 'nope', { title: 'x' })).toBeNull();
  });
});

describe('findEventsByTitle', () => {
  it('ищет запланированные события по части названия', () => {
    make({ title: 'Встреча с Иваном', startAt: at(10, 15), endAt: at(10, 16) });
    make({ title: 'Встреча с командой', startAt: at(11, 15), endAt: at(11, 16) });
    make({ title: 'Обед', startAt: at(12, 15), endAt: at(12, 16) });
    expect(findEventsByTitle(db, 'встреча').map((e) => e.title)).toEqual(['Встреча с Иваном', 'Встреча с командой']);
    expect(findEventsByTitle(db, 'С ИВАНОМ').map((e) => e.title)).toEqual(['Встреча с Иваном']);
    expect(findEventsByTitle(db, 'встреча', 1)).toHaveLength(1);
    expect(findEventsByTitle(db, '%')).toEqual([]);
  });
});
