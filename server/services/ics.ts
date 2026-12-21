import { addDays, parseISO } from 'date-fns';
import type { DB } from '../db';
import { badRequest } from '../lib/http';
import { parseRRule } from '../../shared/recurrence';
import type { EventItem } from '../../shared/types';
import { createEvent, listEvents } from './events';

const PRODID = '-//Secretary//Personal organizer//RU';
const MAX_TITLE = 300;

const pad = (n: number): string => String(n).padStart(2, '0');
const toLocalDate = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// --- Экспорт -----------------------------------------------------------------

/** Сворачивает строку по RFC 5545: продолжение начинается с пробела и не разрывает символ. */
export function foldLine(line: string): string[] {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 74 && current.length > 0) {
      lines.push(current);
      current = ` ${char}`;
      bytes = 1 + size;
    } else {
      current += char;
      bytes += size;
    }
  }
  lines.push(current);
  return lines;
}

/** Экранирует текст по RFC 5545. */
export function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function unescapeText(value: string): string {
  return value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
}

const utcStamp = (date: Date): string =>
  `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
  `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;

/** Идентификатор для внешних календарей: у каждого повтора серии свой. */
export function eventUid(event: EventItem): string {
  return `${(event.recurrenceId ?? event.id).replace(/[^a-zA-Z0-9@.-]/g, '')}@secretary`;
}

/** Календарь в формате iCalendar: каждое событие и каждый повтор серии — отдельный VEVENT. */
export function exportIcs(db: DB, from: string, to: string): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${PRODID}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  const stamp = utcStamp(new Date());
  const add = (...more: string[]): void => {
    lines.push(...more);
  };

  for (const event of listEvents(db, { from, to })) {
    const summary = escapeText(event.title.slice(0, MAX_TITLE));
    add('BEGIN:VEVENT', `UID:${eventUid(event)}`, `DTSTAMP:${stamp}`);
    if (event.allDay) {
      // В iCalendar конец события на весь день исключающий, поэтому он на день позже нашего
      const exclusiveEnd = addDays(parseISO(event.endAt), 1);
      add(`DTSTART;VALUE=DATE:${event.startAt.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${toLocalDate(exclusiveEnd).replace(/-/g, '')}`);
    } else {
      add(`DTSTART:${utcStamp(parseISO(event.startAt))}`, `DTEND:${utcStamp(parseISO(event.endAt))}`);
    }
    add(`SUMMARY:${summary}`);
    if (event.description) add(`DESCRIPTION:${escapeText(event.description)}`);
    if (event.location) add(`LOCATION:${escapeText(event.location)}`);
    if (event.videoUrl) add(`URL:${event.videoUrl}`);
    for (const minutes of event.reminders) {
      add('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:-PT${Math.max(0, minutes)}M`, `DESCRIPTION:${summary}`, 'END:VALARM');
    }
    add('END:VEVENT');
  }
  add('END:VCALENDAR');
  return lines.flatMap(foldLine).join('\r\n') + '\r\n';
}

// --- Импорт ------------------------------------------------------------------

export type Property = { name: string; params: Record<string, string>; value: string };

/** Разбирает строку вида DTSTART;TZID=Europe/Moscow:20260310T090000. */
export function parseProperty(line: string): Property | null {
  let inQuotes = false;
  let split = -1;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') inQuotes = !inQuotes;
    else if (char === ':' && !inQuotes) {
      split = i;
      break;
    }
  }
  if (split < 0) return null;
  const [rawName, ...rawParams] = line.slice(0, split).split(';');
  const params: Record<string, string> = {};
  for (const part of rawParams) {
    const eq = part.indexOf('=');
    if (eq > 0) params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: rawName.toUpperCase(), params, value: line.slice(split + 1) };
}

/** Разворачивает продолжения строк и режет текст на VEVENT (без вложенных блоков вроде VALARM). */
export function splitEvents(text: string): string[][] {
  const unfolded: string[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += raw.slice(1);
    } else {
      unfolded.push(raw);
    }
  }
  const events: string[][] = [];
  let current: string[] | null = null;
  let depth = 0;
  for (const line of unfolded) {
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      current = [];
      depth = 0;
    } else if (upper === 'END:VEVENT') {
      if (current) events.push(current);
      current = null;
    } else if (current) {
      if (upper.startsWith('BEGIN:')) depth += 1;
      else if (upper.startsWith('END:')) depth -= 1;
      else if (depth === 0) current.push(line);
    }
  }
  return events;
}

type Stamp = { year: number; month: number; day: number; hour: number; minute: number; second: number };

/** Штамп iCalendar (20260312T100000) в полях «стенки часов»; null, если дата невозможна. */
export function parseStamp(value: string): Stamp | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?/i.exec(value.trim());
  if (!m) return null;
  const stamp: Stamp = {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hour: Number(m[4] ?? 0),
    minute: Number(m[5] ?? 0),
    second: Number(m[6] ?? 0),
  };
  // Календарь проверяем через UTC: он одинаков в любом поясе
  const check = new Date(Date.UTC(stamp.year, stamp.month - 1, stamp.day));
  if (check.getUTCFullYear() !== stamp.year || check.getUTCMonth() !== stamp.month - 1 || check.getUTCDate() !== stamp.day) {
    return null;
  }
  return stamp.hour > 23 || stamp.minute > 59 || stamp.second > 59 ? null : stamp;
}

/** Смещение пояса в минутах для момента UTC — через Intl, чтобы не тащить таблицу поясов. */
function zoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return Math.round((asUtc - utcMs) / 60000);
}

/** «Стенка часов» в местном времени → момент. */
export function localFromStamp(stamp: string): Date {
  const parsed = parseStamp(stamp);
  if (!parsed) throw badRequest(`Некорректная дата в импортируемом файле: ${stamp}`);
  return new Date(parsed.year, parsed.month - 1, parsed.day, parsed.hour, parsed.minute, parsed.second);
}

/** «Стенка часов» в заданном поясе → момент UTC. */
export function zonedToUtc(stamp: string, timeZone: string): Date {
  const parsed = parseStamp(stamp);
  if (!parsed) throw badRequest(`Некорректная дата в импортируемом файле: ${stamp}`);
  // «Стенка» рассматривается так, как если бы она была UTC: только тогда смещение пояса
  // считается одинаково на компьютерах в разных поясах
  const wall = Date.UTC(parsed.year, parsed.month - 1, parsed.day, parsed.hour, parsed.minute, parsed.second);
  try {
    // Два прохода: на стыке перевода часов смещение меняется между догадкой и результатом
    let utc = wall - zoneOffsetMinutes(wall, timeZone) * 60000;
    utc = wall - zoneOffsetMinutes(utc, timeZone) * 60000;
    return new Date(utc);
  } catch {
    // Неизвестный пояс трактуем как местное время
    return localFromStamp(stamp);
  }
}

/** Длительность ISO 8601 (PT1H30M, P2D, P1W) в минутах. */
export function durationMinutes(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim().toUpperCase());
  if (!m) return null;
  const minutes =
    Number(m[2] || 0) * 10080 +
    Number(m[3] || 0) * 1440 +
    Number(m[4] || 0) * 60 +
    Number(m[5] || 0) +
    Math.round(Number(m[6] || 0) / 60);
  return m[1] === '-' ? -minutes : minutes;
}

/** Дата-время из iCalendar (UTC, поясное или «плавающее») → ISO и признак «весь день». */
export function readDateTime(property: Property): { iso: string; allDay: boolean } {
  const value = property.value.trim();
  if ((property.params.VALUE ?? '').toUpperCase() === 'DATE' || /^\d{8}$/.test(value)) {
    return { iso: toLocalDate(localFromStamp(value)), allDay: true };
  }
  if (/z$/i.test(value)) {
    const stamp = parseStamp(value);
    if (!stamp) throw badRequest(`Некорректная дата в импортируемом файле: ${value}`);
    const date = new Date(Date.UTC(stamp.year, stamp.month - 1, stamp.day, stamp.hour, stamp.minute, stamp.second));
    return { iso: date.toISOString(), allDay: false };
  }
  const zone = property.params.TZID;
  return { iso: (zone ? zonedToUtc(value, zone) : localFromStamp(value)).toISOString(), allDay: false };
}

/** Правило повтора импортируется, только если целиком укладывается в нашу модель. */
function supportedRrule(value: string): string | null {
  const allowed = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'COUNT', 'UNTIL']);
  const rule = value.replace(/^RRULE:/i, '').toUpperCase();
  const parts = rule.split(';').filter(Boolean);
  if (parts.some((part) => !allowed.has(part.split('=')[0]))) return null;
  return parseRRule(rule) ? rule : null;
}

export interface ImportResult {
  imported: number;
  /** Пропущено: дубли, исключения серий, отменённые и события без даты */
  skipped: number;
  events: EventItem[];
}

/** Импортирует события из iCalendar. Дубли — по названию и времени начала — пропускаются. */
export function importIcs(db: DB, text: string, defaultReminders: number[]): ImportResult {
  const result: ImportResult = { imported: 0, skipped: 0, events: [] };
  const isDuplicate = db.prepare(
    "SELECT 1 FROM events WHERE deleted_at IS NULL AND fold(title) = ? AND start_at = ? LIMIT 1",
  );

  for (const lines of splitEvents(text)) {
    const props = lines.map(parseProperty).filter((p): p is Property => p !== null);
    const get = (name: string): Property | undefined => props.find((p) => p.name === name);
    const startProp = get('DTSTART');
    // Исключения серий пропускаем: сама серия импортируется со всеми повторами
    if (get('RECURRENCE-ID') || get('STATUS')?.value.toUpperCase() === 'CANCELLED' || !startProp) {
      result.skipped += 1;
      continue;
    }

    const start = readDateTime(startProp);
    const endProp = get('DTEND');
    let endAt: string;
    if (start.allDay) {
      // Конец в файле исключающий: однодневное событие оканчивается на день позже
      const exclusiveEnd = endProp ? parseISO(readDateTime(endProp).iso) : parseISO(start.iso);
      const inclusiveEnd = addDays(exclusiveEnd, -1);
      endAt = toLocalDate(inclusiveEnd < parseISO(start.iso) ? parseISO(start.iso) : inclusiveEnd);
    } else if (endProp) {
      endAt = readDateTime(endProp).iso;
    } else {
      const duration = get('DURATION') ? durationMinutes(get('DURATION')!.value) : null;
      // Без конца и длительности событие длится час по умолчанию
      endAt = duration !== null ? new Date(parseISO(start.iso).getTime() + duration * 60000).toISOString() : start.iso;
    }

    const title = unescapeText(get('SUMMARY')?.value ?? '').trim().slice(0, MAX_TITLE) || 'Событие';
    if (isDuplicate.get(title.toLowerCase(), start.iso)) {
      result.skipped += 1;
      continue;
    }
    result.events.push(
      createEvent(
        db,
        {
          title,
          kind: 'event',
          startAt: start.iso,
          endAt,
          allDay: start.allDay,
          rrule: get('RRULE') ? supportedRrule(get('RRULE')!.value) : null,
          description: unescapeText(get('DESCRIPTION')?.value ?? ''),
          location: get('LOCATION') ? unescapeText(get('LOCATION')!.value).trim() || null : null,
          videoUrl: get('URL')?.value.trim() || null,
        },
        defaultReminders,
      ),
    );
    result.imported += 1;
  }
  return result;
}
