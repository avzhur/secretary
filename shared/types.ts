export type UUID = string;
/** Момент времени в UTC, например 2026-12-07T10:00:00.000Z */
export type ISOString = string;
/** Локальная дата, например 2026-12-07 */
export type DateString = string;
/** Локальное время, например 09:30 */
export type TimeString = string;

export type Priority = 0 | 1 | 2 | 3;
export type TaskStatus = 'todo' | 'doing' | 'done' | 'cancelled';
export type ProjectStatus = 'active' | 'paused' | 'done' | 'archived';
export type EventKind = 'event' | 'meeting';
export type EventStatus = 'planned' | 'done' | 'cancelled';
export type ItemType = 'task' | 'event' | 'note' | 'project';
export type TrashType = ItemType | 'habit';

export interface Tag {
  id: UUID;
  name: string;
  color: string | null;
}

export interface Project {
  id: UUID;
  title: string;
  description: string;
  color: string;
  status: ProjectStatus;
  deadline: DateString | null;
  position: number;
  createdAt: ISOString;
  updatedAt: ISOString;
  archivedAt: ISOString | null;
}

export interface Task {
  id: UUID;
  title: string;
  description: string;
  projectId: UUID | null;
  status: TaskStatus;
  priority: Priority;
  dueDate: DateString | null;
  dueTime: TimeString | null;
  scheduledStart: ISOString | null;
  scheduledEnd: ISOString | null;
  estimateMinutes: number | null;
  parentId: UUID | null;
  rrule: string | null;
  inbox: boolean;
  completedAt: ISOString | null;
  position: number;
  createdAt: ISOString;
  updatedAt: ISOString;
  deletedAt: ISOString | null;
  tags: Tag[];
  /** Для повторяющейся задачи — повтор, который показывается пользователю сейчас. */
  occurrenceDate: DateString | null;
  /** Для повторяющейся задачи — дата первого повтора серии. */
  repeatStartDate: DateString | null;
}

export interface EventParticipant {
  name: string;
  role?: string;
  contact?: string | null;
}

export interface EventItem {
  id: UUID;
  title: string;
  kind: EventKind;
  description: string;
  location: string | null;
  videoUrl: string | null;
  /** ISO-время. Для событий на весь день — дата YYYY-MM-DD (endAt включительно). */
  startAt: string;
  endAt: string;
  allDay: boolean;
  projectId: UUID | null;
  rrule: string | null;
  reminders: number[];
  participants: EventParticipant[];
  agenda: string;
  status: EventStatus;
  parentId: UUID | null;
  originalStart: string | null;
  createdAt: ISOString;
  updatedAt: ISOString;
  deletedAt: ISOString | null;
  tags: Tag[];
  /** Ключ конкретного повтора серии: `<id серии>@<исходное начало>`. */
  recurrenceId: string | null;
  /** true для повторов, созданных на лету из серии (id указывает на серию). */
  isVirtualOccurrence: boolean;
}

export interface Note {
  id: UUID;
  title: string;
  body: string;
  projectId: UUID | null;
  pinned: boolean;
  inbox: boolean;
  createdAt: ISOString;
  updatedAt: ISOString;
  deletedAt: ISOString | null;
  tags: Tag[];
}

export interface Habit {
  id: UUID;
  title: string;
  emoji: string | null;
  color: string | null;
  /** Дни недели в ISO: 1 — понедельник … 7 — воскресенье */
  weekDays: number[];
  targetPerWeek: number | null;
  position: number;
  createdAt: ISOString;
  archivedAt: ISOString | null;
  deletedAt: ISOString | null;
}

export interface HabitWithChecks extends Habit {
  /** Даты, в которые привычка отмечена */
  checks: DateString[];
  /** Сколько запланированных дней подряд отмечено */
  streak: number;
}

export interface PomodoroSession {
  id: UUID;
  taskId: UUID | null;
  kind: 'focus' | 'short' | 'long';
  startedAt: ISOString;
  endedAt: ISOString;
}

export interface LinkInfo {
  type: ItemType;
  id: UUID;
  title: string;
  subtitle: string | null;
  color: string | null;
}

export interface SearchResultItem {
  type: ItemType;
  id: UUID;
  title: string;
  subtitle: string | null;
  date: string | null;
  color: string | null;
}

export interface GeoPlace {
  id?: number;
  name: string;
  country: string | null;
  admin1: string | null;
  latitude: number;
  longitude: number;
}

export interface WeatherCurrent {
  time: string;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  isDay: boolean;
  precipitation: number;
  weatherCode: number;
  windSpeed: number;
}

export interface WeatherHourly {
  time: string[];
  temperature: number[];
  precipitationProbability: number[];
  weatherCode: number[];
}

export interface WeatherDaily {
  time: DateString[];
  weatherCode: number[];
  tempMax: number[];
  tempMin: number[];
  precipitationProbability: number[];
  sunrise: string[];
  sunset: string[];
}

export interface WeatherData {
  fetchedAt: ISOString;
  timezone: string;
  city: { name: string; country: string | null; lat: number; lon: number } | null;
  current: WeatherCurrent;
  hourly: WeatherHourly;
  daily: WeatherDaily;
  /** true — сеть недоступна, отданы последние сохранённые данные */
  stale: boolean;
}

/** Напоминание, которое сервер присылает вкладкам через SSE (событие reminder). */
export interface ReminderNotice {
  type: 'event' | 'task';
  id: string;
  title: string;
  body: string;
  /** Момент начала события или срока задачи (ISO) */
  at: ISOString;
  /** Куда перейти по щелчку */
  url: string;
}

export interface TodayPayload {
  date: DateString;
  events: EventItem[];
  tasks: Task[];
  overdue: Task[];
  pinnedNotes: Note[];
  habits: HabitWithChecks[];
  /** Сколько записей ждут разбора во входящих (задачи и заметки) */
  inboxCount: number;
}

export interface TodayView extends TodayPayload {
  /** Короткая повестка дня из 3–5 строк */
  briefing: string[];
}

export interface WeekReview {
  weekStart: DateString;
  weekEnd: DateString;
  tasksCompleted: number;
  tasksCreated: number;
  tasksCompletedPerDay: number[];
  tasksOverdueNow: number;
  /** Всего записей во входящих: задачи + заметки */
  inboxCount: number;
  inboxTasks: number;
  inboxNotes: number;
  meetingMinutes: number;
  pomodoroMinutes: number;
  habitChecks: number;
  habitTarget: number;
  projects: Array<{
    id: UUID;
    title: string;
    color: string;
    done: number;
    total: number;
    deadline: DateString | null;
  }>;
  projectsWithoutNextStep: Array<{ id: UUID; title: string }>;
}

export interface PlannedBlock {
  taskId: UUID;
  title: string;
  start: ISOString;
  end: ISOString;
  dueDate: DateString | null;
  priority: Priority;
  estimateMinutes: number | null;
}

export interface AutoPlanResult {
  placed: PlannedBlock[];
  unplaced: Array<{ taskId: UUID; title: string; reason: string }>;
  /** Свободное рабочее время по дням до расстановки */
  days: Array<{ date: DateString; freeMinutes: number; dayOff: boolean }>;
}

export interface TrashItem {
  type: TrashType;
  id: UUID;
  title: string;
  deletedAt: ISOString;
}

export interface AssistantThread {
  id: UUID;
  title: string;
  createdAt: ISOString;
  updatedAt: ISOString;
}

export interface ToolCallLink {
  label: string;
  href: string;
}

/** Типы данных, которые могут измениться после вызова инструмента ассистента. */
export type ToolChangeType = 'task' | 'event' | 'note' | 'project' | 'habit';

export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result: string;
  ok: boolean;
  /** Короткое описание выполненного действия на русском */
  summary: string;
  /** Ссылки на созданные или изменённые элементы */
  links: ToolCallLink[];
  /** Что нужно обновить в интерфейсе после изменения данных */
  changed?: ToolChangeType;
}

export interface AssistantMessage {
  id: UUID;
  threadId: UUID;
  role: 'user' | 'assistant';
  content: string;
  toolCalls: ToolCallRecord[];
  createdAt: ISOString;
  error: string | null;
}

export interface AssistantThreadDetails {
  thread: AssistantThread;
  messages: AssistantMessage[];
}

export type AssistantStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; call: ToolCallRecord }
  | { type: 'done'; message: AssistantMessage }
  | { type: 'error'; error: string; message: AssistantMessage };

export interface MeetingMinutes {
  summary: string;
  decisions: string[];
  actionItems: Array<{ title: string; assignee: string | null; dueDate: DateString | null }>;
}
