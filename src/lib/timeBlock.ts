import { toMoment } from '@/lib/dates';
import type { TaskCreateInput } from '@shared/schemas';

export interface TimeBlockDraft {
  blockDate: string;
  blockStart: string;
  blockEnd: string;
}

export type TimeBlockError = 'incomplete' | 'same';

/** Ошибка тайм-блока: пустой блок допустим, заполненный требует разного времени начала и конца. */
export function timeBlockError(draft: TimeBlockDraft): TimeBlockError | null {
  if (!draft.blockDate) return null;
  if (!draft.blockStart || !draft.blockEnd) return 'incomplete';
  if (draft.blockStart === draft.blockEnd) return 'same';
  return null;
}

/** Конец раньше начала означает, что блок заканчивается на следующий день. */
export function isOvernightBlock(draft: TimeBlockDraft): boolean {
  return Boolean(draft.blockDate && draft.blockStart && draft.blockEnd && draft.blockEnd < draft.blockStart);
}

/** Локальные моменты начала и конца тайм-блока; для переходящего через полночь конец переносится на следующий день. */
export function blockMoments(draft: TimeBlockDraft): Pick<TaskCreateInput, 'scheduledStart' | 'scheduledEnd'> | null {
  if (timeBlockError(draft) !== null) return null;
  const start = toMoment(draft.blockDate, draft.blockStart);
  const end = toMoment(draft.blockDate, draft.blockEnd);
  if (isOvernightBlock(draft)) end.setDate(end.getDate() + 1);
  return { scheduledStart: start.toISOString(), scheduledEnd: end.toISOString() };
}
