import { describe, expect, it } from 'vitest';
import {
  RECURRENCE_PRESETS,
  describeRRule,
  expandRecurrence,
  parseRRule,
  stripUntil,
  toLocalDate,
  toLocalTime,
  toRRule,
  withUntil,
} from '../../shared/recurrence';

const dates = (rule: Parameters<typeof expandRecurrence>[0], from: string, to: string, time: string | null = null) =>
  expandRecurrence(rule, { date: '2026-03-10', time }, new Date(`${from}T00:00:00`), new Date(`${to}T23:59:59`)).map(
    toLocalDate,
  );

describe('parseRRule / toRRule', () => {
  it('разбирает все части правила', () => {
    expect(parseRRule('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20260401T000000Z')).toEqual({
      freq: 'WEEKLY',
      interval: 2,
      byDay: [0, 2],
      count: null,
      until: '2026-04-01',
    });
    expect(parseRRule('FREQ=DAILY;COUNT=5')).toMatchObject({ freq: 'DAILY', interval: 1, count: 5 });
  });

  it('возвращает null для пустого и нераспознанного значения', () => {
    expect(parseRRule(null)).toBeNull();
    expect(parseRRule('')).toBeNull();
    expect(parseRRule('FREQ=HOURLY')).toBeNull();
    expect(parseRRule('каждый день')).toBeNull();
  });

  it('приводит правило к канонической записи', () => {
    const preset = RECURRENCE_PRESETS.find((p) => p.label === 'По будням')!;
    expect(toRRule(parseRRule(preset.value)!)).toBe(preset.value);
    expect(toRRule({ freq: 'DAILY', interval: 0, byDay: null, count: null, until: null })).toBe(
      'FREQ=DAILY;INTERVAL=1',
    );
  });

  it('ставит и снимает границу UNTIL, сохраняя остальное правило', () => {
    expect(withUntil('FREQ=DAILY;INTERVAL=1', '2026-12-28')).toBe('FREQ=DAILY;INTERVAL=1;UNTIL=20261228');
    expect(withUntil('FREQ=DAILY;INTERVAL=1;UNTIL=20261228', null)).toBe('FREQ=DAILY;INTERVAL=1');
    expect(stripUntil('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261231')).toBe(
      'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR',
    );
    // Распознанные пресеты после снятия UNTIL снова совпадают с опциями интерфейса
    expect(stripUntil('FREQ=DAILY;INTERVAL=1;UNTIL=20261228')).toBe(RECURRENCE_PRESETS[0].value);
  });
});

describe('expandRecurrence', () => {
  // 10 марта 2026 — вторник
  it('каждый день', () => {
    expect(dates(parseRRule('FREQ=DAILY;INTERVAL=1')!, '2026-03-10', '2026-03-14')).toEqual([
      '2026-03-10',
      '2026-03-11',
      '2026-03-12',
      '2026-03-13',
      '2026-03-14',
    ]);
  });

  it('не заходит раньше первого повтора, даже если диапазон шире', () => {
    expect(dates(parseRRule('FREQ=DAILY;INTERVAL=1')!, '2026-03-01', '2026-03-11')).toEqual([
      '2026-03-10',
      '2026-03-11',
    ]);
  });

  it('через день', () => {
    expect(dates(parseRRule('FREQ=DAILY;INTERVAL=2')!, '2026-03-10', '2026-03-16')).toEqual([
      '2026-03-10',
      '2026-03-12',
      '2026-03-14',
      '2026-03-16',
    ]);
  });

  it('по будням: выходные пропускаются', () => {
    const rule = parseRRule(RECURRENCE_PRESETS[1].value)!;
    expect(dates(rule, '2026-03-09', '2026-03-22')).toEqual([
      '2026-03-10',
      '2026-03-11',
      '2026-03-12',
      '2026-03-13',
      '2026-03-16',
      '2026-03-17',
      '2026-03-18',
      '2026-03-19',
      '2026-03-20',
    ]);
  });

  it('каждую неделю — в тот же день недели', () => {
    expect(dates(parseRRule('FREQ=WEEKLY;INTERVAL=1')!, '2026-03-10', '2026-04-10')).toEqual([
      '2026-03-10',
      '2026-03-17',
      '2026-03-24',
      '2026-03-31',
      '2026-04-07',
    ]);
  });

  it('раз в две недели', () => {
    expect(dates(parseRRule('FREQ=WEEKLY;INTERVAL=2')!, '2026-03-10', '2026-04-10')).toEqual([
      '2026-03-10',
      '2026-03-24',
      '2026-04-07',
    ]);
  });

  it('каждый месяц: в месяцах без такого числа повтор пропускается', () => {
    const rule = parseRRule('FREQ=MONTHLY;INTERVAL=1')!;
    const list = expandRecurrence(
      { ...rule },
      { date: '2026-01-31', time: null },
      new Date('2026-01-01T00:00:00'),
      new Date('2026-07-01T00:00:00'),
    ).map(toLocalDate);
    expect(list).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
  });

  it('каждый год: 29 февраля выпадает только в високосные годы', () => {
    const rule = parseRRule('FREQ=YEARLY;INTERVAL=1')!;
    const list = expandRecurrence(
      rule,
      { date: '2024-02-29', time: null },
      new Date('2024-01-01T00:00:00'),
      new Date('2029-01-01T00:00:00'),
    ).map(toLocalDate);
    expect(list).toEqual(['2024-02-29', '2028-02-29']);
  });

  it('COUNT ограничивает число повторов с начала серии', () => {
    const rule = parseRRule('FREQ=DAILY;COUNT=3')!;
    expect(dates(rule, '2026-03-10', '2026-12-31')).toHaveLength(3);
    // Все повторы уже позади — в дальнем диапазоне ничего нет
    expect(dates(rule, '2026-04-01', '2026-12-31')).toEqual([]);
  });

  it('UNTIL ограничивает серию по дате', () => {
    const rule = parseRRule('FREQ=DAILY;UNTIL=20260312')!;
    expect(dates(rule, '2026-03-10', '2026-03-20')).toEqual(['2026-03-10', '2026-03-11', '2026-03-12']);
  });

  it('повторы идут в назначенное местное время', () => {
    const rule = parseRRule('FREQ=DAILY;INTERVAL=1')!;
    const list = expandRecurrence(
      rule,
      { date: '2026-03-10', time: '15:30' },
      new Date('2026-03-10T00:00:00'),
      new Date('2026-03-11T23:59:59'),
    );
    expect(list.map(toLocalTime)).toEqual(['15:30', '15:30']);
  });
});

describe('describeRRule', () => {
  it('называет пресеты по-русски', () => {
    for (const preset of RECURRENCE_PRESETS) {
      expect(describeRRule(preset.value)).toBe(preset.label);
    }
  });

  it('описывает нестандартные правила и отсутствие повтора', () => {
    expect(describeRRule('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,FR')).toBe('Еженедельно: пн, пт');
    expect(describeRRule('FREQ=DAILY;INTERVAL=3')).toBe('Каждые 3 дня');
    // Пресет узнаётся раньше общего описания
    expect(describeRRule('FREQ=MONTHLY;INTERVAL=1', '2026-03-10')).toBe('Каждый месяц');
    expect(describeRRule('FREQ=MONTHLY;INTERVAL=2', '2026-03-10')).toBe('Раз в 2 мес. 10-го');
    expect(describeRRule('FREQ=YEARLY;INTERVAL=1', '2026-03-10')).toBe('Каждый год');
    expect(describeRRule('FREQ=YEARLY;INTERVAL=3', '2026-03-10')).toBe('Раз в 3 года');
    expect(describeRRule(null)).toBe('Не повторяется');
    expect(describeRRule('абракадабра')).toBe('Не повторяется');
  });
});
