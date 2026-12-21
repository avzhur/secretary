import type { ISOString, Priority } from './types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_RE =
  /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

export function isValidDateString(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isValidIso(value: string): boolean {
  return ISO_RE.test(value) && !Number.isNaN(new Date(value).getTime());
}

export const PRIORITY_VALUES: ReadonlyArray<Priority> = [0, 1, 2, 3];

export function isPriority(value: unknown): value is Priority {
  return typeof value === 'number' && (PRIORITY_VALUES as readonly number[]).includes(value);
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Удаляет управляющие символы и ограничивает длину — для строк, которые попадают в текстовые поля. */
export function cleanText(value: string, max = 300): string {
  // Управляющие символы здесь вычищаются намеренно
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

export function isIsoOrDate(value: string): boolean {
  return isValidDateString(value) || isValidIso(value);
}

const graphemeSegmenter = new Intl.Segmenter('ru', { granularity: 'grapheme' });

/** Counts user-perceived characters (graphemes), so multi-codepoint emoji count as one. */
export function graphemeLength(value: string): number {
  let count = 0;
  for (const _ of graphemeSegmenter.segment(value)) count++;
  return count;
}

/** Truncates a string to the given number of graphemes without breaking multi-codepoint emoji. */
export function truncateGraphemes(value: string, max: number): string {
  if (graphemeLength(value) <= max) return value;
  let result = '';
  let count = 0;
  for (const { segment } of graphemeSegmenter.segment(value)) {
    if (count >= max) break;
    result += segment;
    count++;
  }
  return result;
}

export type { ISOString };
