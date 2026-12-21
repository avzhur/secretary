import type { DateString, GeoPlace, ISOString, Priority, TimeString, UUID } from './types';

export type DraftKind = 'task' | 'event' | 'note';

export type RecognizedType =
  | 'kind'
  | 'date'
  | 'time'
  | 'recurrence'
  | 'priority'
  | 'project'
  | 'tag'
  | 'location'
  | 'duration'
  | 'deadline'
  | 'estimate'
  | 'url';

export interface RecognizedToken {
  text: string;
  type: RecognizedType;
}

/** Результат разбора фразы из быстрого добавления. */
export interface ParsedDraft {
  kind: DraftKind;
  title: string;
  /** Для события */
  startAt: ISOString | null;
  endAt: ISOString | null;
  allDay: boolean;
  /** Дата события на весь день */
  dayDate: DateString | null;
  /** true, если в названии есть слово из словаря встреч */
  meeting: boolean;
  /** Для задачи */
  dueDate: DateString | null;
  dueTime: TimeString | null;
  estimateMinutes: number | null;
  /** Общее */
  priority: Priority;
  rrule: string | null;
  /** Название проекта из #тега (существующий проект или новое название). */
  projectTitle: string | null;
  projectId: UUID | null;
  tags: string[];
  location: string | null;
  /** Ссылка на звонок, найденная в тексте */
  videoUrl: string | null;
  /** Текст заметки (всё, что не попало в заголовок) */
  body: string;
  recognized: RecognizedToken[];
  warnings: string[];
}

export interface ParseRequest {
  text: string;
  /** «Сейчас» — чтобы разбор «завтра» был предсказуемым в тестах. */
  now?: ISOString;
}

export interface QuickCreateRequest {
  draft: ParsedDraft;
  /** Создать как черновик без открытия диалога. */
  openAfter?: boolean;
}

export interface QuickCreateResult {
  type: DraftKind;
  id: UUID;
  title: string;
  /** Куда перейти, чтобы показать созданное */
  url: string;
}

export interface CitySuggestion {
  name: string;
  /** Регион: отличает одноимённые города */
  admin1: string | null;
  country: string | null;
  lat: number;
  lon: number;
}

export type { GeoPlace };
