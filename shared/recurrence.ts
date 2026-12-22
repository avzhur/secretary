import { addDays, addMonths, addYears, parse, startOfWeek } from 'date-fns';
import { MONTHS_GENITIVE, WEEKDAYS_SHORT } from './constants';
import type { DateString, TimeString } from './types';

export type RecurrenceFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/** byDay — дни недели, 0 — понедельник … 6 — воскресенье. */
export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number;
  byDay: number[] | null;
  count: number | null;
  until: DateString | null;
}

const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const FREQS: RecurrenceFreq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

export function parseRRule(value: string | null | undefined): RecurrenceRule | null {
  if (!value) return null;
  const src = value.replace(/^RRULE:/i, '').toUpperCase();
  const parts: Record<string, string> = {};
  for (const chunk of src.split(';')) {
    const i = chunk.indexOf('=');
    if (i > 0) parts[chunk.slice(0, i)] = chunk.slice(i + 1);
  }
  const freq = parts.FREQ as RecurrenceFreq;
  if (!FREQS.includes(freq)) return null;
  const interval = Math.max(1, Number(parts.INTERVAL) || 1);
  const byDay = parts.BYDAY
    ? parts.BYDAY
        .split(',')
        .map((d) => BYDAY.indexOf(d.replace(/^[+-]?\d+/, '')))
        .filter((i) => i >= 0)
    : null;
  const count = parts.COUNT ? Number(parts.COUNT) : null;
  let until: DateString | null = null;
  if (parts.UNTIL) {
    const digits = parts.UNTIL.replace(/\D/g, '').slice(0, 8);
    if (digits.length === 8) until = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return {
    freq,
    interval,
    byDay: byDay && byDay.length ? Array.from(new Set(byDay)).sort() : null,
    count: count && count > 0 ? count : null,
    until,
  };
}

export function toRRule(rule: RecurrenceRule): string {
  const parts = [`FREQ=${rule.freq}`, `INTERVAL=${Math.max(1, Math.round(rule.interval))}`];
  if (rule.byDay && rule.byDay.length && rule.freq === 'WEEKLY') {
    parts.push(`BYDAY=${rule.byDay.map((d) => BYDAY[d]).join(',')}`);
  }
  if (rule.count) parts.push(`COUNT=${Math.round(rule.count)}`);
  if (rule.until) parts.push(`UNTIL=${rule.until.replace(/-/g, '')}`);
  return parts.join(';');
}

/** Sets or clears the UNTIL boundary of an RRULE while keeping the rest of the rule. */
export function withUntil(value: string, until: DateString | null): string {
  const rule = parseRRule(value);
  if (!rule) return value;
  return toRRule({ ...rule, until });
}

/** Returns an RRULE without UNTIL — the base shape matched against the UI presets. */
export function stripUntil(value: string): string {
  const rule = parseRRule(value);
  if (!rule) return value;
  return toRRule({ ...rule, until: null });
}

/** Черновики повторов для интерфейса. */
export const RECURRENCE_PRESETS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'FREQ=DAILY;INTERVAL=1', label: 'Каждый день' },
  { value: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR', label: 'По будням' },
  { value: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=SA,SU', label: 'По выходным' },
  { value: 'FREQ=WEEKLY;INTERVAL=1', label: 'Каждую неделю' },
  { value: 'FREQ=MONTHLY;INTERVAL=1', label: 'Каждый месяц' },
  { value: 'FREQ=YEARLY;INTERVAL=1', label: 'Каждый год' },
];

export const RECURRENCE_NONE = '__none';

export function parseLocalDate(value: DateString): Date {
  return parse(value, 'yyyy-MM-dd', new Date());
}

export function toLocalDate(date: Date): DateString {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toLocalTime(date: Date): TimeString {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export interface RecurrenceStart {
  date: DateString;
  time: TimeString | null;
}

/**
 * Моменты повторов (локальные Date) в диапазоне [from, to] включительно.
 * Время повторов — местное, поэтому переход на зимнее время не сдвигает события.
 */
export function expandRecurrence(
  rule: RecurrenceRule,
  start: RecurrenceStart,
  from: Date,
  to: Date,
): Date[] {
  const startDate = parseLocalDate(start.date);
  const [h, m] = (start.time ?? '00:00').split(':').map(Number);
  const hours = Number.isFinite(h) ? h : 0;
  const minutes = Number.isFinite(m) ? m : 0;
  const lastDay = rule.until ? parseLocalDate(rule.until) : null;
  // Повторы не могут быть раньше первого и позже to; для COUNT считаем с самого начала.
  const hardLimit = addDays(startDate, 366 * 15);
  const result: Date[] = [];
  let seen = 0;

  const push = (dayDate: Date): boolean => {
    if (dayDate < startDate) return true;
    if (lastDay && dayDate > lastDay) return false;
    const candidate = new Date(
      dayDate.getFullYear(),
      dayDate.getMonth(),
      dayDate.getDate(),
      hours,
      minutes,
      0,
      0,
    );
    if (candidate > to) return false;
    seen += 1;
    if (rule.count && seen > rule.count) return false;
    if (candidate >= from) result.push(candidate);
    return true;
  };

  const weekdayOfStart = (startDate.getDay() + 6) % 7;
  // Дни должны идти по возрастанию — от этого зависит подсчёт при COUNT.
  const days = [...(rule.byDay ?? [weekdayOfStart])].sort((a, b) => a - b);

  if (rule.freq === 'DAILY') {
    for (let i = 0; i < 5500; i += rule.interval) {
      const d = addDays(startDate, i);
      if (d > hardLimit) break;
      if (!push(d)) break;
    }
  } else if (rule.freq === 'WEEKLY') {
    const weekStart = startOfWeek(startDate, { weekStartsOn: 1 });
    for (let w = 0; w < 1200; w += rule.interval) {
      let stop = false;
      for (const day of days) {
        const d = addDays(addDays(weekStart, w * 7), day);
        if (d > hardLimit) {
          stop = true;
          break;
        }
        if (!push(d)) {
          stop = true;
          break;
        }
      }
      if (stop) break;
    }
  } else if (rule.freq === 'MONTHLY') {
    const dom = startDate.getDate();
    for (let i = 0; i < 180; i += rule.interval) {
      const base = addMonths(startDate, i);
      if (base.getDate() !== dom) continue;
      if (base > hardLimit) break;
      if (!push(base)) break;
    }
  } else {
    for (let i = 0; i < 15; i += rule.interval) {
      const base = addYears(startDate, i);
      if (base.getDate() !== startDate.getDate() || base.getMonth() !== startDate.getMonth()) continue;
      if (base > hardLimit) break;
      if (!push(base)) break;
    }
  }
  return result;
}

/** Краткое описание повтора по-русски. */
export function describeRRule(value: string | null | undefined, startDate?: DateString | null): string {
  const rule = parseRRule(value);
  if (!rule) return 'Не повторяется';
  const preset = RECURRENCE_PRESETS.find((p) => p.value === toRRule(rule));
  if (preset) return preset.label;
  if (rule.count) return `Повторяется ${rule.count} раз`;
  if (rule.freq === 'WEEKLY' && rule.byDay) {
    const names = rule.byDay.map((d) => WEEKDAYS_SHORT[d].toLowerCase()).join(', ');
    return rule.interval === 1 ? `Еженедельно: ${names}` : `Каждые ${rule.interval} нед. по ${names}`;
  }
  if (rule.freq === 'DAILY') return rule.interval === 1 ? 'Ежедневно' : `Каждые ${rule.interval} дня`;
  if (rule.freq === 'MONTHLY') {
    const day = startDate ? Number(startDate.slice(8, 10)) : null;
    return rule.interval === 1
      ? `Ежемесячно${day ? ` ${day}-го` : ''}`
      : `Раз в ${rule.interval} мес.${day ? ` ${day}-го` : ''}`;
  }
  if (rule.freq === 'YEARLY') {
    const day = startDate ? Number(startDate.slice(8, 10)) : null;
    const month = startDate ? Number(startDate.slice(5, 7)) - 1 : null;
    const monthName = month !== null && month >= 0 ? MONTHS_GENITIVE[month] : '';
    return rule.interval === 1 ? `Ежегодно${day ? ` ${day} ${monthName}` : ''}` : `Раз в ${rule.interval} года`;
  }
  return 'Повторяется';
}
