import { api, ApiError, parseApiError, qs } from './api';
import { CLIENT_ID } from './client';
import type { CitySuggestion, ParsedDraft, QuickCreateResult } from '@shared/nlp';
import type {
  EventCreateInput,
  EventUpdateInput,
  HabitCreateInput,
  HabitUpdateInput,
  LlmTestInput,
  MinutesInput,
  NoteCreateInput,
  ProjectCreateInput,
  ProjectUpdateInput,
  QuickCreateInput,
  SettingsPatch,
  TaskCreateInput,
  TaskUpdateInput,
} from '@shared/schemas';
import type { SettingsView } from '@shared/settings';
import type {
  AssistantMessage,
  AssistantThread,
  AssistantThreadDetails,
  AutoPlanResult,
  DateString,
  EventItem,
  EventKind,
  HabitWithChecks,
  ItemType,
  LinkInfo,
  MeetingMinutes,
  Note,
  PomodoroSession,
  Project,
  SearchResultItem,
  Tag,
  Task,
  TaskStatus,
  TodayView,
  ToolCallRecord,
  TrashItem,
  TrashType,
  WeatherData,
  WeekReview,
} from '@shared/types';

// --- Типы ответов, которых нет в shared --------------------------------------

export interface TaskFilter {
  status?: TaskStatus[];
  projectId?: string;
  tag?: string;
  inbox?: boolean;
  from?: DateString;
  to?: DateString;
  search?: string;
}

export interface NoteFilter {
  projectId?: string;
  tag?: string;
  pinned?: boolean;
  inbox?: boolean;
  search?: string;
}

export interface EventRange {
  from: DateString;
  to: DateString;
  kind?: EventKind;
}

export interface ProjectStats {
  total: number;
  done: number;
  doing: number;
}

export interface ProjectWithStats extends Project {
  stats: ProjectStats;
}

export interface ProjectDetails {
  project: Project;
  stats: ProjectStats;
  tasks: Task[];
  events: { upcoming: EventItem[]; past: EventItem[] };
  notes: Note[];
}

export interface TagWithCount extends Tag {
  count: number;
}

export interface BackupInfo {
  name: string;
  size: number;
  date: DateString;
}

export interface PomodoroToday {
  date: DateString;
  count: number;
  focusMinutes: number;
}

export interface LinkEnd {
  type: ItemType | 'project';
  id: string;
}

// --- Задачи ------------------------------------------------------------------

export const tasksApi = {
  list: (filter: TaskFilter = {}): Promise<Task[]> => api.get(`/tasks${qs(filter)}`),
  get: (id: string): Promise<{ task: Task; subtasks: Task[] }> => api.get(`/tasks/${id}`),
  create: (input: TaskCreateInput): Promise<Task> => api.post('/tasks', input),
  update: (id: string, patch: TaskUpdateInput): Promise<Task> => api.patch(`/tasks/${id}`, patch),
  /** scope=one с occurrenceDate удаляет только один повтор серии. */
  remove: (id: string, scope?: 'one' | 'all', occurrenceDate?: DateString): Promise<{ ok: true }> =>
    api.delete(`/tasks/${id}${qs({ scope, occurrenceDate })}`),
  complete: (id: string, occurrenceDate?: DateString): Promise<Task> =>
    api.post(`/tasks/${id}/complete`, { occurrenceDate }),
  uncomplete: (id: string, occurrenceDate?: DateString): Promise<Task> =>
    api.post(`/tasks/${id}/uncomplete`, { occurrenceDate }),
  subtasks: (id: string): Promise<Task[]> => api.get(`/tasks/${id}/subtasks`),
  links: (id: string): Promise<LinkInfo[]> => api.get(`/tasks/${id}/links`),
  reorder: (columns: Array<{ status?: TaskStatus; projectId?: string | null; ids: string[] }>): Promise<{ ok: true }> =>
    api.post('/tasks/reorder', { columns }),
  batch: (
    ids: string[],
    action: 'complete' | 'uncomplete' | 'delete' | 'update',
    patch?: TaskUpdateInput,
  ): Promise<{ affected: number }> => api.post('/tasks/batch', { ids, action, patch }),
};

// --- Проекты -----------------------------------------------------------------

export const projectsApi = {
  list: (includeArchived = false): Promise<ProjectWithStats[]> =>
    api.get(`/projects${qs({ includeArchived })}`),
  get: (id: string): Promise<ProjectDetails> => api.get(`/projects/${id}`),
  create: (input: ProjectCreateInput): Promise<Project> => api.post('/projects', input),
  update: (id: string, patch: ProjectUpdateInput): Promise<Project> => api.patch(`/projects/${id}`, patch),
  reorder: (ids: string[]): Promise<{ ok: true }> => api.post('/projects/reorder', { ids }),
  remove: (id: string): Promise<{ ok: true }> => api.delete(`/projects/${id}`),
  links: (id: string): Promise<LinkInfo[]> => api.get(`/projects/${id}/links`),
};

// --- События и встречи -------------------------------------------------------

export const eventsApi = {
  list: (range: EventRange): Promise<EventItem[]> => api.get(`/events${qs(range)}`),
  get: (id: string, occurrenceStart?: string): Promise<EventItem> =>
    api.get(`/events/${id}${qs({ occurrenceStart })}`),
  create: (input: EventCreateInput): Promise<EventItem> => api.post('/events', input),
  update: (id: string, patch: EventUpdateInput): Promise<EventItem> => api.patch(`/events/${id}`, patch),
  /** scope=one с occurrenceStart отменяет или удаляет только один повтор серии. */
  remove: (id: string, scope?: 'one' | 'all', occurrenceStart?: string): Promise<{ ok: true }> =>
    api.delete(`/events/${id}${qs({ scope, occurrenceStart })}`),
  meetings: (days?: number): Promise<EventItem[]> => api.get(`/meetings${qs({ days })}`),
  links: (id: string): Promise<LinkInfo[]> => api.get(`/events/${id}/links`),
  notes: (id: string): Promise<Note[]> => api.get(`/events/${id}/notes`),
};

// --- Заметки -----------------------------------------------------------------

export const notesApi = {
  list: (filter: NoteFilter = {}): Promise<Note[]> => api.get(`/notes${qs(filter)}`),
  get: (id: string): Promise<{ note: Note; backlinks: Note[]; links: LinkInfo[] }> => api.get(`/notes/${id}`),
  create: (input: NoteCreateInput): Promise<Note> => api.post('/notes', input),
  update: (id: string, patch: NoteCreateInput): Promise<Note> => api.patch(`/notes/${id}`, patch),
  remove: (id: string): Promise<{ ok: true }> => api.delete(`/notes/${id}`),
  links: (id: string): Promise<LinkInfo[]> => api.get(`/notes/${id}/links`),
  toTasks: (id: string): Promise<{ created: Task[]; skipped: number }> => api.post(`/notes/${id}/tasks`, {}),
};

// --- Теги и связи ------------------------------------------------------------

export const tagsApi = {
  list: (): Promise<TagWithCount[]> => api.get('/tags'),
};

export const linksApi = {
  list: (end: LinkEnd): Promise<LinkInfo[]> => api.get(`/links${qs({ type: end.type, id: end.id })}`),
  set: (item: LinkEnd, linked: LinkEnd): Promise<{ ok: true }> =>
    api.post('/links', { itemType: item.type, itemId: item.id, linkedType: linked.type, linkedId: linked.id }),
  remove: (item: LinkEnd, linked: LinkEnd): Promise<{ removed: boolean }> =>
    api.delete('/links', { itemType: item.type, itemId: item.id, linkedType: linked.type, linkedId: linked.id }),
};

// --- Привычки и помодоро -----------------------------------------------------

export const habitsApi = {
  list: (includeArchived = false): Promise<HabitWithChecks[]> => api.get(`/habits${qs({ includeArchived })}`),
  create: (input: HabitCreateInput): Promise<HabitWithChecks> => api.post('/habits', input),
  update: (id: string, patch: HabitUpdateInput & { archived?: boolean }): Promise<HabitWithChecks> =>
    api.patch(`/habits/${id}`, patch),
  remove: (id: string): Promise<{ ok: true }> => api.delete(`/habits/${id}`),
  check: (id: string, date?: DateString, checked?: boolean): Promise<{ checked: boolean; habit: HabitWithChecks }> =>
    api.post(`/habits/${id}/check`, { date, checked }),
};

export const pomodoroApi = {
  sessions: (from: DateString, to: DateString): Promise<PomodoroSession[]> =>
    api.get(`/pomodoro/sessions${qs({ from, to })}`),
  today: (): Promise<PomodoroToday> => api.get('/pomodoro/today'),
  add: (session: { taskId?: string | null; kind: 'focus' | 'short' | 'long'; startedAt: string; endedAt: string }): Promise<PomodoroSession> =>
    api.post('/pomodoro/sessions', session),
};

// --- Корзина, настройки, поиск -----------------------------------------------

export const trashApi = {
  list: (): Promise<TrashItem[]> => api.get('/trash'),
  restore: (type: TrashType, id: string): Promise<{ ok: true }> => api.post(`/trash/${type}/${id}/restore`),
  purge: (type: TrashType, id: string): Promise<{ ok: true }> => api.delete(`/trash/${type}/${id}`),
  empty: (): Promise<{ removed: number }> => api.delete('/trash'),
};

export const settingsApi = {
  get: (): Promise<SettingsView> => api.get('/settings'),
  update: (patch: SettingsPatch): Promise<SettingsView> => api.patch('/settings', patch),
};

export const searchApi = {
  search: (query: string): Promise<SearchResultItem[]> => api.get(`/search${qs({ q: query })}`),
};

// --- Секретарь ---------------------------------------------------------------

export const todayApi = {
  get: (date?: DateString): Promise<TodayView> => api.get(`/today${qs({ date })}`),
};

export const weatherApi = {
  get: (): Promise<WeatherData> => api.get('/weather'),
  cities: (query: string): Promise<CitySuggestion[]> => api.get(`/cities${qs({ q: query })}`),
};

export const quickAddApi = {
  parse: (text: string): Promise<ParsedDraft> => api.post('/parse', { text }),
  create: (input: QuickCreateInput): Promise<QuickCreateResult> => api.post('/quick-create', input),
};

export const telegramApi = {
  /** Тестовое сообщение; токен и chat_id можно передать до сохранения настроек. */
  test: (input: { botToken?: string; chatId?: string }): Promise<{ ok: true }> => api.post('/telegram/test', input),
};

export const reviewApi = {
  get: (date?: DateString): Promise<WeekReview> => api.get(`/review${qs({ date })}`),
};

export const plannerApi = {
  preview: (from?: DateString, to?: DateString): Promise<AutoPlanResult> =>
    api.get(`/planner/preview${qs({ from, to })}`),
  apply: (items: Array<{ taskId: string; start: string; end: string }>): Promise<{ applied: number }> =>
    api.post('/planner/apply', { items }),
};

// --- Календарь и копии -------------------------------------------------------

export const calendarApi = {
  /** Адрес выгрузки: месяц назад и год вперёд. */
  exportUrl: (): string => `/api/calendar/export.ics`,
  import: (text: string): Promise<{ imported: number; skipped: number }> =>
    api.uploadText('/calendar/import', text, 'text/calendar') as Promise<{ imported: number; skipped: number }>,
};

export const backupApi = {
  list: (): Promise<BackupInfo[]> => api.get('/backup'),
  create: (): Promise<{ name: string }> => api.post('/backup'),
  exportFile: (): Promise<void> => api.download('/backup/export', 'secretary-backup.json'),
  import: (payload: unknown): Promise<{ backup: string; counts: Record<string, number> }> =>
    api.post('/backup/import', payload),
};

// --- Ассистент (LLM) ---------------------------------------------------------

export const llmApi = {
  /** Проверка соединения; незаполненные поля берутся из сохранённых настроек. */
  test: (input: LlmTestInput): Promise<{ ok: true }> => api.post('/llm/test', input),
};

export interface AssistantStreamHandlers {
  onDelta?: (text: string) => void;
  onTool?: (call: ToolCallRecord) => void;
  onDone?: (message: AssistantMessage) => void;
  onError?: (error: string, message: AssistantMessage) => void;
}

/** Разбирает поток SSE от сервера и передаёт события обработчикам. */
async function readAssistantStream(response: Response, handlers: AssistantStreamHandlers): Promise<void> {
  const body = response.body;
  if (!body) throw new Error('Сервер не прислал поток ответа');
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;

  const handle = (block: string) => {
    let event = '';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (event === '' || data.length === 0) return;
    let payload: unknown;
    try {
      payload = JSON.parse(data.join('\n'));
    } catch {
      return;
    }
    if (event === 'delta') handlers.onDelta?.((payload as { text?: string }).text ?? '');
    else if (event === 'tool') handlers.onTool?.(payload as ToolCallRecord);
    else if (event === 'done') {
      finished = true;
      handlers.onDone?.(payload as AssistantMessage);
    } else if (event === 'error') {
      const value = payload as { error?: string; message: AssistantMessage };
      finished = true;
      handlers.onError?.(value.error ?? 'Ошибка ассистента', value.message);
    }
  };

  while (!finished) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf('\n\n');
    while (index >= 0 && !finished) {
      const block = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      handle(block);
      index = buffer.indexOf('\n\n');
    }
  }
  if (!finished) await reader.cancel().catch(() => undefined);
}

export const assistantApi = {
  threads: (): Promise<AssistantThread[]> => api.get('/assistant/threads'),
  thread: (id: string): Promise<AssistantThreadDetails> => api.get(`/assistant/threads/${id}`),
  createThread: (title?: string): Promise<AssistantThread> => api.post('/assistant/threads', { title }),
  removeThread: (id: string): Promise<{ ok: true }> => api.delete(`/assistant/threads/${id}`),
  /** Протокол встречи по заметкам пользователя. */
  minutes: (input: MinutesInput): Promise<MeetingMinutes> => api.post('/assistant/minutes', input),

  /** Отправляет сообщение и читает ответ потоком; отмена — через signal. */
  async send(
    threadId: string,
    message: string,
    handlers: AssistantStreamHandlers,
    signal?: AbortSignal,
  ): Promise<void> {
    let response: Response;
    try {
      response = await fetch(`/api/assistant/threads/${threadId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_ID },
        body: JSON.stringify({ message }),
        signal,
      });
    } catch {
      if (signal?.aborted) return;
      throw new ApiError(0, 'Сервер недоступен. Запущено ли приложение?');
    }
    if (!response.ok) throw await parseApiError(response);
    try {
      await readAssistantStream(response, handlers);
    } catch {
      // При отмене сервер сохраняет частичный ответ — ошибку не показываем
      if (signal?.aborted) return;
      throw new ApiError(0, 'Соединение с ассистентом прервалось');
    }
  },
};
