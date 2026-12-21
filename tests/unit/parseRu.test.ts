import { describe, expect, it } from 'vitest';
import { format } from 'date-fns';
import { parseRu } from '../../server/nlp/parseRu';
import type { ParsedDraft } from '../../shared/nlp';

/** Вторник, 10 марта 2026, 12:00 по местному времени. */
const NOW = new Date(2026, 2, 10, 12, 0, 0);
const parse = (text: string, projectNames?: string[]): ParsedDraft =>
  parseRu(text, { now: NOW, workStart: '09:00', workEnd: '18:00', projectNames });

/** Локальные дата и время момента: «2026-03-11 15:00». */
const at = (iso: string | null): string | null => (iso ? format(new Date(iso), 'yyyy-MM-dd HH:mm') : null);

describe('события и встречи', () => {
  it('встреча с Иваном завтра в 15:00', () => {
    const draft = parse('встреча с Иваном завтра в 15:00');
    expect(draft.kind).toBe('event');
    expect(draft.meeting).toBe(true);
    expect(draft.title).toBe('Встреча с Иваном');
    expect(at(draft.startAt)).toBe('2026-03-11 15:00');
    expect(at(draft.endAt)).toBe('2026-03-11 16:00');
    expect(draft.allDay).toBe(false);
  });

  it('созвон с командой через 2 часа', () => {
    const draft = parse('созвон с командой через 2 часа');
    expect(draft).toMatchObject({ kind: 'event', meeting: true, title: 'Созвон с командой' });
    expect(at(draft.startAt)).toBe('2026-03-10 14:00');
  });

  it('распознанные фрагменты перечисляются для подсветки', () => {
    const draft = parse('встреча завтра в 15:00');
    expect(draft.recognized).toEqual([
      { text: 'встреча', type: 'kind' },
      { text: 'завтра', type: 'date' },
      { text: 'в 15:00', type: 'time' },
    ]);
  });

  it('повторяющиеся события', () => {
    const weekdays = parse('зарядка по будням в 9:00');
    expect(weekdays).toMatchObject({
      kind: 'event',
      title: 'Зарядка',
      rrule: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR',
    });
    // Девять часов сегодня уже прошло — серия начинается завтра
    expect(at(weekdays.startAt)).toBe('2026-03-11 09:00');

    const yoga = parse('Йога по вторникам и четвергам в 19:00');
    expect(yoga.rrule).toBe('FREQ=WEEKLY;INTERVAL=1;BYDAY=TU,TH');
    expect(at(yoga.startAt)).toBe('2026-03-10 19:00');

    // Только дата, без времени — это задача
    const daily = parse('таблетка каждый день');
    expect(daily).toMatchObject({ kind: 'task', rrule: 'FREQ=DAILY;INTERVAL=1', dueDate: '2026-03-10' });

    const monday = parse('планёрка каждый понедельник в 10:00');
    expect(monday.rrule).toBe('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO');
    expect(at(monday.startAt)).toBe('2026-03-16 10:00');

    const monthly = parse('каждый месяц в 5 числа платить за квартиру');
    expect(monthly.rrule).toBe('FREQ=MONTHLY;INTERVAL=1');
    expect(monthly.kind).toBe('task');
  });
});

describe('время в событиях', () => {
  it.each([
    ['стоматолог в 3 часа дня', '2026-03-10 15:00'],
    ['ужин в 9 вечера', '2026-03-10 21:00'],
    ['обед в 13-30', '2026-03-10 13:30'],
    ['звонок в 3', '2026-03-10 15:00'],
    ['завтрак с командой завтра в 8 утра', '2026-03-11 08:00'],
    ['обед в 12 дня', '2026-03-11 12:00'], // сейчас ровно 12:00 — сегодня уже поздно
    ['полдник в полдень', '2026-03-11 12:00'],
    ['вечеринка вечером', '2026-03-10 18:00'],
    ['йога завтра в 10', '2026-03-11 10:00'],
    ['конференция 15 мая в 10:00', '2026-05-15 10:00'],
    ['массаж через неделю в 11:00', '2026-03-17 11:00'],
    ['йога через 30 минут', '2026-03-10 12:30'],
  ] as const)('%s → %s', (text, expected) => {
    expect(at(parse(text).startAt)).toBe(expected);
  });

  it('длительность и интервал', () => {
    const lunch = parse('Обед в 14:00 на 30 минут');
    expect([at(lunch.startAt), at(lunch.endAt)]).toEqual(['2026-03-10 14:00', '2026-03-10 14:30']);

    const long = parse('Йога на 2 часа завтра в 10');
    expect([at(long.startAt), at(long.endAt)]).toEqual(['2026-03-11 10:00', '2026-03-11 12:00']);

    const range = parse('совещание в среду с 11:30 до 12:00 место: Переговорка 3');
    expect([at(range.startAt), at(range.endAt)]).toEqual(['2026-03-11 11:30', '2026-03-11 12:00']);
    expect(range.location).toBe('Переговорка 3');
    expect(range.title).toBe('Совещание');

    // Время сегодня уже прошло — событие переносится на завтра
    const passed = parse('стрим с 10 до 12');
    expect(at(passed.startAt)).toBe('2026-03-11 10:00');
    expect(at(passed.endAt)).toBe('2026-03-11 12:00');
  });

  it('часть суток после работы берётся из рабочих часов', () => {
    expect(at(parse('прогулка после работы').startAt)).toBe('2026-03-10 18:00');
    // Девять часов сегодня уже прошло — завтра
    expect(at(parse('зарядка до работы').startAt)).toBe('2026-03-11 09:00');
  });

  it('встреча на весь день и ссылка на звонок', () => {
    const allDay = parse('встреча в следующий вторник');
    expect(allDay).toMatchObject({ kind: 'event', allDay: true, dayDate: '2026-03-17' });
    expect(allDay.startAt).toBeNull();

    const call = parse('созвон https://meet.google.com/abc-123 завтра');
    expect(call.videoUrl).toBe('https://meet.google.com/abc-123');
    expect(call.title).toBe('Созвон');
    expect(call.dayDate).toBe('2026-03-11');
  });

  it('без даты и времени событие ставится на сегодня с предупреждением', () => {
    const draft = parse('встреча с Иваном');
    expect(draft).toMatchObject({ kind: 'event', title: 'Встреча с Иваном', allDay: true, dayDate: '2026-03-10' });
    expect(draft.warnings).toHaveLength(1);
  });
});

describe('задачи', () => {
  it('сдать отчёт до пятницы !срочно #Работа', () => {
    const draft = parse('сдать отчёт до пятницы !срочно #Работа');
    expect(draft).toMatchObject({
      kind: 'task',
      title: 'Сдать отчёт',
      dueDate: '2026-03-13',
      priority: 3,
      tags: ['Работа'],
      projectTitle: null,
    });
    expect(draft.recognized.map((t) => t.type)).toEqual(['deadline', 'priority', 'priority', 'tag']);
  });

  it('срок со временем остаётся задачей, а не событием', () => {
    expect(parse('отчёт до пятницы в 18:00')).toMatchObject({
      kind: 'task',
      title: 'Отчёт',
      dueDate: '2026-03-13',
      dueTime: '18:00',
    });
  });

  it('#тег становится проектом, если проект с таким названием существует', () => {
    const draft = parse('сдать отчёт до пятницы !срочно #работа', ['Дом', 'Работа']);
    expect(draft.projectTitle).toBe('Работа');
    expect(draft.tags).toEqual([]);
    expect(parse('купить гвозди #ремонт', ['Работа']).tags).toEqual(['ремонт']);
  });

  it('без даты задача уходит во входящие', () => {
    expect(parse('Купить молоко')).toMatchObject({
      kind: 'task',
      title: 'Купить молоко',
      dueDate: null,
      dueTime: null,
      priority: 0,
    });
  });

  it('задача с действием и временем остаётся задачей', () => {
    expect(parse('позвонить маме завтра в 18:00')).toMatchObject({
      kind: 'task',
      title: 'Позвонить маме',
      dueDate: '2026-03-11',
      dueTime: '18:00',
    });
  });

  it('каждый день принимать таблетки в 9:00', () => {
    const draft = parse('каждый день принимать таблетки в 9:00');
    expect(draft).toMatchObject({ kind: 'task', title: 'Принимать таблетки', rrule: 'FREQ=DAILY;INTERVAL=1' });
    expect([draft.dueDate, draft.dueTime]).toEqual(['2026-03-11', '09:00']);
  });

  it('напоминание — это задача со временем', () => {
    expect(parse('напомни вынести мусор вечером')).toMatchObject({
      kind: 'task',
      title: 'Вынести мусор',
      dueDate: '2026-03-10',
      dueTime: '18:00',
    });
  });

  it('задача: подготовить отчёт к среде', () => {
    expect(parse('задача: подготовить отчёт к среде')).toMatchObject({
      kind: 'task',
      title: 'Подготовить отчёт',
      dueDate: '2026-03-11',
    });
  });

  it('оценка времени из длительности', () => {
    expect(parse('подготовить презентацию 2 часа')).toMatchObject({ title: 'Подготовить презентацию', estimateMinutes: 120 });
    expect(parse('набросок полчаса')).toMatchObject({ title: 'Набросок', estimateMinutes: 30 });
    // «2 дня» — не оценка, остаётся в заголовке
    expect(parse('выписка 2 дня')).toMatchObject({ title: 'Выписка 2 дня', estimateMinutes: null });
  });
});

describe('приоритет', () => {
  it.each([
    ['отчёт срочно', 3],
    ['отчёт !!!', 3],
    ['отчёт важно', 2],
    ['! купить хлеб', 2],
    ['отчёт не срочно', 1],
    ['отчёт можно потом', 1],
  ] as const)('%s → %i', (text, priority) => {
    const draft = parse(text);
    expect(draft.priority).toBe(priority);
    expect(draft.kind).toBe('task');
  });

  it('восклицательный знак в конце фразы — не приоритет', () => {
    expect(parse('Купить хлеб!')).toMatchObject({ title: 'Купить хлеб!', priority: 0 });
  });
});

describe('даты в задачах', () => {
  it.each([
    ['отчёт 01.04.2026', '2026-04-01'],
    ['отчёт 2026-04-01', '2026-04-01'],
    ['сдача проекта к 1 июня', '2026-06-01'],
    ['отчёт в этот четверг', '2026-03-12'],
    ['отчёт в следующую пятницу', '2026-03-20'],
    ['отчёт пт', '2026-03-13'],
    ['Налоги не позже 15 апреля', '2026-04-15'],
    ['позвонить в банк через 2 дня', '2026-03-12'],
    ['Через неделю сдать проект', '2026-03-17'],
    ['отчёт послезавтра', '2026-03-12'],
    ['отчёт на следующей неделе', '2026-03-16'],
    ['отчёт 5 числа', '2026-04-05'],
  ] as const)('%s → %s', (text, dueDate) => {
    expect(parse(text).dueDate).toBe(dueDate);
  });

  it('прошедшая дата без года переносится на следующий год', () => {
    const draft = parse('отчёт 01.01');
    expect(draft.dueDate).toBe('2027-01-01');
    expect(draft.warnings).toHaveLength(1);
  });

  it('невозможные даты не распознаются', () => {
    const draft = parse('отчёт 32.13');
    expect(draft.dueDate).toBeNull();
    expect(draft.title).toBe('Отчёт 32.13');
  });
});

describe('заголовок и тип', () => {
  it('служебные слова не остаются по краям заголовка', () => {
    expect(parse('встреча в завтра в 15:00').title).toBe('Встреча');
    expect(parse('сдать отчёт до').title).toBe('Сдать отчёт');
    expect(parse('  купить   молоко  ').title).toBe('Купить молоко');
  });

  it('заметка с разделителем', () => {
    expect(parse('заметка: идеи для отпуска')).toMatchObject({ kind: 'note', title: 'Идеи для отпуска' });
    // Без разделителя слово остаётся, но тип всё равно заметка — даже если в тексте есть «встреча»
    expect(parse('заметка о встрече')).toMatchObject({ kind: 'note', title: 'Заметка о встрече' });
    // Слово без разделителя остаётся в заголовке
    expect(parse('идея приложения')).toMatchObject({ kind: 'note', title: 'Идея приложения' });
  });

  it('пустой текст и текст только с датой', () => {
    expect(parse('   ')).toMatchObject({ kind: 'task', title: 'Задача', dueDate: null });
    expect(parse('завтра')).toMatchObject({ kind: 'task', title: 'Задача', dueDate: '2026-03-11' });
    expect(parse('15:00')).toMatchObject({ kind: 'event', title: 'Событие' });
    expect(at(parse('15:00').startAt)).toBe('2026-03-10 15:00');
  });

  it('число без «час» не становится временем', () => {
    const draft = parse('отчёт в 2 раза больше');
    expect(draft.dueTime).toBeNull();
    expect(draft.dueDate).toBeNull();
    expect(draft.title).toBe('Отчёт в 2 раза больше');
  });
});
