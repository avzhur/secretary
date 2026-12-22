import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventItem, Task } from '../../shared/types';
import {
  addMinutes,
  agendaDayLabel,
  atMinutes,
  coversDay,
  isGridEvent,
  layoutLanes,
  markedDays,
  moreLabel,
  periodTitle,
  resolveCalendarView,
  shiftPeriod,
  snap,
  splitTasks,
  isCalendarView,
  viewDays,
  viewRange,
  weekdayLabel,
} from '../../src/lib/calendar';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 18, 12, 0, 0)); // пятница, 18 декабря 2026
});

afterEach(() => {
  vi.useRealTimers();
});

const event = (patch: Partial<EventItem>): EventItem => ({
  id: 'e1',
  title: 'Событие',
  kind: 'event',
  description: '',
  location: null,
  videoUrl: null,
  startAt: new Date(2026, 11, 18, 10, 0).toISOString(),
  endAt: new Date(2026, 11, 18, 11, 0).toISOString(),
  allDay: false,
  projectId: null,
  rrule: null,
  reminders: [],
  participants: [],
  agenda: '',
  status: 'planned',
  parentId: null,
  originalStart: null,
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
  tags: [],
  recurrenceId: null,
  isVirtualOccurrence: false,
  ...patch,
});

const task = (patch: Partial<Task>): Task => ({
  id: 't1',
  title: 'Задача',
  description: '',
  projectId: null,
  status: 'todo',
  priority: 0,
  dueDate: null,
  dueTime: null,
  scheduledStart: null,
  scheduledEnd: null,
  estimateMinutes: null,
  parentId: null,
  rrule: null,
  inbox: false,
  completedAt: null,
  position: 0,
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
  tags: [],
  occurrenceDate: null,
  repeatStartDate: null,
  ...patch,
});

const local = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

describe('выбор вида календаря', () => {
  it('URL-параметр имеет приоритет, если он корректный', () => {
    expect(resolveCalendarView('week', 'month')).toBe('week');
    expect(resolveCalendarView('agenda', undefined)).toBe('agenda');
  });

  it('без параметра URL используется сохранённый выбор, а не месяц по умолчанию', () => {
    expect(resolveCalendarView(null, 'week')).toBe('week');
    expect(resolveCalendarView('', 'fortnight')).toBe('fortnight');
    expect(resolveCalendarView(undefined, 'day')).toBe('day');
  });

  it('некорректные значения игнорируются, запасной вариант — месяц', () => {
    expect(resolveCalendarView('year', 'week')).toBe('week');
    expect(resolveCalendarView(null, 'year')).toBe('month');
    expect(resolveCalendarView(null, null)).toBe('month');
    expect(isCalendarView('agenda')).toBe(true);
    expect(isCalendarView('month')).toBe(true);
    expect(isCalendarView('year')).toBe(false);
    expect(isCalendarView(null)).toBe(false);
  });
});

describe('viewDays и viewRange', () => {
  it('день — одна дата, неделя — с понедельника по воскресенье', () => {
    const anchor = new Date(2026, 11, 18, 12); // пятница
    expect(viewDays('day', anchor).map(local)).toEqual(['2026-12-18']);
    expect(viewDays('week', anchor).map(local)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
  });

  it('две недели — 14 дней подряд, повестка — 14 дней с опорной даты', () => {
    const anchor = new Date(2026, 11, 18, 12);
    const twoWeeks = viewDays('fortnight', anchor);
    expect(twoWeeks).toHaveLength(14);
    expect(local(twoWeeks[0])).toBe('2026-12-14');
    expect(local(twoWeeks[13])).toBe('2026-12-27');
    const agenda = viewDays('agenda', anchor);
    expect(agenda).toHaveLength(14);
    expect(local(agenda[0])).toBe('2026-12-18');
    expect(local(agenda[13])).toBe('2026-12-31');
  });

  it('месяц — полная сетка, диапазон покрывает все дни', () => {
    const anchor = new Date(2026, 11, 18, 12);
    const days = viewDays('month', anchor);
    expect(days.length % 7).toBe(0);
    expect(days.some((day) => local(day) === '2026-12-01')).toBe(true);
    expect(days.some((day) => local(day) === '2026-12-31')).toBe(true);
    const range = viewRange('week', anchor);
    expect(range.from).toBe('2026-12-14');
    expect(range.to).toBe('2026-12-20');
    expect(range.days).toHaveLength(7);
  });
});

describe('periodTitle и shiftPeriod', () => {
  it('заголовки видов', () => {
    const anchor = new Date(2026, 11, 18, 12);
    expect(periodTitle('month', anchor).toLowerCase()).toContain('декабрь');
    expect(periodTitle('day', anchor)).toContain('18');
    expect(periodTitle('week', anchor)).toBe('14–20 декабря');
    expect(periodTitle('fortnight', anchor)).toBe('14–27 декабря');
    expect(periodTitle('agenda', anchor)).toBe('18 декабря – 31 декабря');
  });

  it('сдвиг месяца не выходит за пределы короткого месяца', () => {
    const jan31 = new Date(2026, 0, 31, 12);
    const feb = shiftPeriod('month', jan31, 1);
    expect([feb.getFullYear(), feb.getMonth(), feb.getDate()]).toEqual([2026, 1, 28]);
    const back = shiftPeriod('month', feb, -1);
    expect([back.getFullYear(), back.getMonth(), back.getDate()]).toEqual([2026, 0, 28]);
  });

  it('шаги недели, двух недель, дня и повестки', () => {
    const anchor = new Date(2026, 11, 18, 12);
    expect(local(shiftPeriod('day', anchor, 1))).toBe('2026-12-19');
    expect(local(shiftPeriod('week', anchor, -1))).toBe('2026-12-11');
    expect(local(shiftPeriod('fortnight', anchor, 1))).toBe('2027-01-01');
    expect(local(shiftPeriod('agenda', anchor, -1))).toBe('2026-12-04');
  });
});

describe('события в сетке и по дням', () => {
  it('в сетку попадают события с временем в пределах суток', () => {
    expect(isGridEvent(event({}))).toBe(true);
    expect(isGridEvent(event({ allDay: true }))).toBe(false);
    // Окончание ровно в полночь следующего дня — ещё тот же день
    const midnight = event({
      startAt: new Date(2026, 11, 18, 23, 0).toISOString(),
      endAt: new Date(2026, 11, 19, 0, 0).toISOString(),
    });
    expect(isGridEvent(midnight)).toBe(true);
    const multiDay = event({
      startAt: new Date(2026, 11, 18, 23, 0).toISOString(),
      endAt: new Date(2026, 11, 19, 1, 0).toISOString(),
    });
    expect(isGridEvent(multiDay)).toBe(false);
  });

  it('многосуточные события охватывают все дни, включая конечный', () => {
    const allDay = event({ allDay: true, startAt: '2026-12-18', endAt: '2026-12-20' });
    expect(coversDay(allDay, '2026-12-17')).toBe(false);
    expect(coversDay(allDay, '2026-12-18')).toBe(true);
    expect(coversDay(allDay, '2026-12-20')).toBe(true);
    expect(coversDay(allDay, '2026-12-21')).toBe(false);
    const timed = event({
      startAt: new Date(2026, 11, 18, 22, 0).toISOString(),
      endAt: new Date(2026, 11, 19, 2, 0).toISOString(),
    });
    expect(coversDay(timed, '2026-12-18')).toBe(true);
    expect(coversDay(timed, '2026-12-19')).toBe(true);
    expect(coversDay(timed, '2026-12-20')).toBe(false);
  });
});

describe('арифметика времени', () => {
  it('snap округляет к шагу вверх, вниз и к ближайшему', () => {
    expect(snap(0)).toBe(0);
    expect(snap(7)).toBe(0);
    expect(snap(8)).toBe(15);
    expect(snap(22)).toBe(15);
    expect(snap(23)).toBe(30);
    expect(snap(61, 'ceil')).toBe(75);
    expect(snap(61, 'floor')).toBe(60);
    expect(snap(61, 'round', 30)).toBe(60);
  });

  it('addMinutes и atMinutes не зависят от перехода часов', () => {
    const base = new Date(2026, 11, 18, 10, 0);
    expect(addMinutes(base, 90).getHours()).toBe(11);
    expect(addMinutes(base, 90).getMinutes()).toBe(30);
    expect(addMinutes(base, -61).getHours()).toBe(8);
    expect(addMinutes(base, -61).getMinutes()).toBe(59);
    const day = new Date(2026, 11, 18, 12);
    const at = atMinutes(day, 75);
    expect([at.getHours(), at.getMinutes(), at.getSeconds()]).toEqual([1, 15, 0]);
  });
});

describe('раскладка пересекающихся блоков', () => {
  it('непересекающиеся интервалы получают ширину во всю колонку', () => {
    expect(layoutLanes([{ start: 0, end: 60 }, { start: 60, end: 120 }])).toEqual([
      { lane: 0, lanes: 1 },
      { lane: 0, lanes: 1 },
    ]);
  });

  it('пересекающиеся блоки делят дорожки, вложенные — две', () => {
    const layout = layoutLanes([
      { start: 0, end: 120 },
      { start: 30, end: 90 },
      { start: 60, end: 150 },
      { start: 180, end: 240 },
    ]);
    expect(layout[0]).toEqual({ lane: 0, lanes: 3 });
    expect(layout[1]).toEqual({ lane: 1, lanes: 3 });
    expect(layout[2]).toEqual({ lane: 2, lanes: 3 });
    expect(layout[3]).toEqual({ lane: 0, lanes: 1 });
  });

  it('порядок результата совпадает с порядком входа', () => {
    const layout = layoutLanes([
      { start: 60, end: 90 },
      { start: 0, end: 120 },
    ]);
    expect(layout[0].lane).toBe(1);
    expect(layout[1].lane).toBe(0);
    expect(layout[0].lanes).toBe(2);
  });
});

describe('задачи, отметки и подписи', () => {
  it('splitTasks делит задачи на блоки и сроки, задача может попасть в оба списка', () => {
    const start = new Date(2026, 11, 18, 10).toISOString();
    const end = new Date(2026, 11, 18, 11).toISOString();
    const both = task({ id: 'both', scheduledStart: start, scheduledEnd: end, dueDate: '2026-12-18' });
    const dueOnly = task({ id: 'due', dueDate: '2026-12-19' });
    const blockOnly = task({ id: 'block', scheduledStart: start, scheduledEnd: end });
    const result = splitTasks([both, dueOnly, blockOnly]);
    expect(result.blocks.map((t) => t.id)).toEqual(['both', 'block']);
    expect(result.due.map((t) => t.id)).toEqual(['both', 'due']);
  });

  it('markedDays отмечает дни событий и сроков задач', () => {
    const allDay = event({ allDay: true, startAt: '2026-12-18', endAt: '2026-12-20' });
    const timed = event({
      startAt: new Date(2026, 11, 22, 23, 0).toISOString(),
      endAt: new Date(2026, 11, 23, 1, 0).toISOString(),
    });
    const marked = markedDays([allDay, timed], [task({ dueDate: '2026-12-25' })]);
    expect([...marked].sort()).toEqual(['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-22', '2026-12-23', '2026-12-25']);
  });

  it('markedDays отмечает дни тайм-блоков задач, в том числе переходящих через полночь', () => {
    const morning = task({
      id: 'block-1',
      dueDate: null,
      scheduledStart: new Date(2026, 11, 21, 9, 0).toISOString(),
      scheduledEnd: new Date(2026, 11, 21, 10, 0).toISOString(),
    });
    const overnight = task({
      id: 'block-2',
      dueDate: null,
      scheduledStart: new Date(2026, 11, 22, 23, 0).toISOString(),
      scheduledEnd: new Date(2026, 11, 23, 1, 0).toISOString(),
    });
    expect([...markedDays([], [], [morning, overnight])].sort()).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
  });

  it('подпись дня повестки и метка дня недели', () => {
    expect(agendaDayLabel(new Date(2026, 11, 18, 12))).toBe('Сегодня');
    expect(agendaDayLabel(new Date(2026, 11, 19, 12))).toContain('19');
    expect(weekdayLabel(new Date(2026, 11, 14, 12))).toBe('Пн');
    expect(weekdayLabel(new Date(2026, 11, 20, 12))).toBe('Вс');
  });

  it('moreLabel подставляет число', () => {
    expect(moreLabel(3)).toContain('3');
  });
});
