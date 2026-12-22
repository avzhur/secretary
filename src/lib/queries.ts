import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toLocalDate } from '@shared/recurrence';
import type { SettingsPatch } from '@shared/schemas';
import {
  assistantApi,
  backupApi,
  calendarApi,
  eventsApi,
  habitsApi,
  linksApi,
  llmApi,
  notesApi,
  plannerApi,
  pomodoroApi,
  projectsApi,
  quickAddApi,
  reviewApi,
  searchApi,
  settingsApi,
  tagsApi,
  tasksApi,
  telegramApi,
  todayApi,
  trashApi,
  weatherApi,
  type EventRange,
  type LinkEnd,
  type NoteFilter,
  type TaskFilter,
} from './endpoints';
import { qs } from './api';

/** Ключи запросов. Инвалидация по префиксу затрагивает все вложенные ключи. */
export const keys = {
  tasks: (filter: TaskFilter = {}) => ['tasks', qs({ ...filter })] as const,
  task: (id: string) => ['tasks', 'item', id] as const,
  projects: (includeArchived: boolean) => ['projects', includeArchived] as const,
  project: (id: string) => ['projects', 'item', id] as const,
  events: (range: EventRange) => ['events', range.from, range.to, range.kind ?? ''] as const,
  event: (id: string) => ['events', 'item', id] as const,
  meetings: (days: number) => ['meetings', days] as const,
  notes: (filter: NoteFilter = {}) => ['notes', qs({ ...filter })] as const,
  note: (id: string) => ['notes', 'item', id] as const,
  links: (end: LinkEnd) => ['links', end.type, end.id] as const,
  tags: ['tags'] as const,
  habits: (includeArchived: boolean) => ['habits', includeArchived] as const,
  pomodoro: ['pomodoro'] as const,
  trash: ['trash'] as const,
  settings: ['settings'] as const,
  search: (query: string) => ['search', query] as const,
  today: (date: string) => ['today', date] as const,
  weather: ['weather'] as const,
  review: (date: string) => ['review', date] as const,
  planner: (from: string, to: string) => ['planner', from, to] as const,
  backups: ['backups'] as const,
  assistantThreads: ['assistant', 'threads'] as const,
  assistantThread: (id: string) => ['assistant', 'thread', id] as const,
};

/** Семейства ключей, которые затрагивает изменение объекта каждого типа. */
const AFFECTED: Record<string, ReadonlyArray<readonly unknown[]>> = {
  task: [['tasks'], ['today'], ['search'], ['review'], ['planner'], ['projects'], ['meetings']],
  event: [['events'], ['meetings'], ['today'], ['search'], ['review'], ['projects'], ['planner']],
  note: [['notes'], ['today'], ['search'], ['projects'], ['links'], ['tasks'], ['events'], ['review']],
  project: [['projects'], ['tasks'], ['events'], ['notes'], ['search'], ['today']],
  habit: [['habits'], ['today'], ['review']],
  pomodoro: [['pomodoro'], ['today'], ['review']],
  settings: [['settings'], ['events'], ['tasks']],
  all: [
    ['tasks'], ['projects'], ['events'], ['meetings'], ['notes'], ['links'], ['tags'], ['habits'],
    ['today'], ['search'], ['review'], ['planner'], ['trash'], ['settings'],
  ],
};

/** Помечает устаревшими запросы, которых касается изменение объекта данного типа. */
export function invalidateType(queryClient: QueryClient, type: string) {
  const families = AFFECTED[type];
  if (!families) {
    void queryClient.invalidateQueries();
    return;
  }
  for (const key of families) void queryClient.invalidateQueries({ queryKey: key });
}

/** Изменение данных: после успеха помечает устаревшими запросы, которых оно касается.
 *  silent — ошибки показывает сама форма, а не всплывашка. */
function useChange<TVariables, TData>(type: string, mutationFn: (variables: TVariables) => Promise<TData>, silent = false) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    meta: silent ? { silent: true } : undefined,
    onSuccess: () => invalidateType(queryClient, type),
  });
}

// --- Задачи ------------------------------------------------------------------

export function useTasks(filter: TaskFilter = {}, enabled = true) {
  return useQuery({ queryKey: keys.tasks(filter), queryFn: () => tasksApi.list(filter), enabled });
}

export function useTask(id: string | undefined) {
  return useQuery({
    queryKey: keys.task(id ?? ''),
    queryFn: () => tasksApi.get(id ?? ''),
    enabled: Boolean(id),
  });
}

export const useCreateTask = (silent = false) => useChange('task', tasksApi.create, silent);

export const useUpdateTask = (silent = false) =>
  useChange(
    'task',
    ({ id, patch }: { id: string; patch: Parameters<typeof tasksApi.update>[1] }) => tasksApi.update(id, patch),
    silent,
  );

export const useDeleteTask = () =>
  useChange('task', (args: Parameters<typeof tasksApi.remove>) => tasksApi.remove(...args));

/** Отметка о выполнении повторяющейся задачи относится к конкретному повтору (occurrenceDate). */
export const useToggleTask = () =>
  useChange(
    'task',
    ({ task, done }: { task: { id: string; occurrenceDate: string | null }; done: boolean }) =>
      done
        ? tasksApi.complete(task.id, task.occurrenceDate ?? undefined)
        : tasksApi.uncomplete(task.id, task.occurrenceDate ?? undefined),
  );

export const useBatchTasks = () => useChange('task', (args: Parameters<typeof tasksApi.batch>) => tasksApi.batch(...args));

export const useReorderTasks = () => useChange('task', tasksApi.reorder);

// --- Проекты -----------------------------------------------------------------

export function useProjects(includeArchived = false) {
  return useQuery({ queryKey: keys.projects(includeArchived), queryFn: () => projectsApi.list(includeArchived) });
}

export function useProject(id: string | undefined) {
  return useQuery({
    queryKey: keys.project(id ?? ''),
    queryFn: () => projectsApi.get(id ?? ''),
    enabled: Boolean(id),
  });
}

export const useCreateProject = (silent = false) => useChange('project', projectsApi.create, silent);

export const useUpdateProject = (silent = false) =>
  useChange(
    'project',
    ({ id, patch }: { id: string; patch: Parameters<typeof projectsApi.update>[1] }) => projectsApi.update(id, patch),
    silent,
  );

export const useReorderProjects = () => useChange('project', projectsApi.reorder);

export const useDeleteProject = () => useChange('project', projectsApi.remove);

// --- События и встречи -------------------------------------------------------

export function useEvents(range: EventRange) {
  return useQuery({ queryKey: keys.events(range), queryFn: () => eventsApi.list(range) });
}

export const useCreateEvent = (silent = false) => useChange('event', eventsApi.create, silent);

export const useUpdateEvent = (silent = false) =>
  useChange(
    'event',
    ({ id, patch }: { id: string; patch: Parameters<typeof eventsApi.update>[1] }) => eventsApi.update(id, patch),
    silent,
  );

export const useDeleteEvent = () =>
  useChange('event', (args: Parameters<typeof eventsApi.remove>) => eventsApi.remove(...args));

/** Заметки, связанные с событием через таблицу связей. */
export function useEventNotes(id: string | null) {
  return useQuery({
    queryKey: [...keys.event(id ?? ''), 'notes'],
    queryFn: () => eventsApi.notes(id ?? ''),
    enabled: Boolean(id),
  });
}

export const useSetLink = () => useChange('all', (args: Parameters<typeof linksApi.set>) => linksApi.set(...args));

export const useRemoveLink = () =>
  useChange('all', (args: Parameters<typeof linksApi.remove>) => linksApi.remove(...args));

export function useMeetings(days = 14) {
  return useQuery({ queryKey: keys.meetings(days), queryFn: () => eventsApi.meetings(days) });
}

// --- Заметки -----------------------------------------------------------------

export function useNotes(filter: NoteFilter = {}, enabled = true) {
  return useQuery({ queryKey: keys.notes(filter), queryFn: () => notesApi.list(filter), enabled });
}

/** Поиск проекта по id — для названий и цветов в списках. */
export function useProjectLookup() {
  const projects = useProjects();
  return (id: string | null) => projects.data?.find((project) => project.id === id);
}

export function useNote(id: string | undefined) {
  return useQuery({
    queryKey: keys.note(id ?? ''),
    queryFn: () => notesApi.get(id ?? ''),
    enabled: Boolean(id),
  });
}

export const useCreateNote = (silent = false) => useChange('note', notesApi.create, silent);

export const useUpdateNote = (silent = false) =>
  useChange(
    'note',
    ({ id, patch }: { id: string; patch: Parameters<typeof notesApi.update>[1] }) => notesApi.update(id, patch),
    silent,
  );

export const useDeleteNote = (silent = false) => useChange('note', notesApi.remove, silent);

export const useNoteToTasks = (silent = true) => useChange('note', notesApi.toTasks, silent);

// --- Теги, связи, привычки ---------------------------------------------------

export function useTags() {
  return useQuery({ queryKey: keys.tags, queryFn: tagsApi.list });
}

export function useLinks(end: LinkEnd | null) {
  return useQuery({
    queryKey: end ? keys.links(end) : (['links', 'none'] as const),
    queryFn: () => (end ? linksApi.list(end) : Promise.resolve([])),
    enabled: Boolean(end),
  });
}

export function useHabits(includeArchived = false) {
  return useQuery({ queryKey: keys.habits(includeArchived), queryFn: () => habitsApi.list(includeArchived) });
}

export const useToggleHabit = () =>
  useChange('habit', (args: Parameters<typeof habitsApi.check>) => habitsApi.check(...args));

export const useCreateHabit = (silent = false) => useChange('habit', habitsApi.create, silent);

export const useUpdateHabit = (silent = false) =>
  useChange(
    'habit',
    ({ id, patch }: { id: string; patch: Parameters<typeof habitsApi.update>[1] }) => habitsApi.update(id, patch),
    silent,
  );

export const useDeleteHabit = () => useChange('habit', habitsApi.remove);

export function usePomodoroToday() {
  return useQuery({ queryKey: keys.pomodoro, queryFn: pomodoroApi.today });
}

export const useAddPomodoroSession = () =>
  useChange('pomodoro', (session: Parameters<typeof pomodoroApi.add>[0]) => pomodoroApi.add(session));

// --- Корзина, настройки, поиск -----------------------------------------------

export function useTrash() {
  return useQuery({ queryKey: keys.trash, queryFn: trashApi.list });
}

export const useRestoreTrash = () =>
  useChange('all', (args: Parameters<typeof trashApi.restore>) => trashApi.restore(...args));

export const usePurgeTrash = () =>
  useChange('all', (args: Parameters<typeof trashApi.purge>) => trashApi.purge(...args));

export const useEmptyTrash = () => useChange('all', () => trashApi.empty());

export function useSettings() {
  return useQuery({ queryKey: keys.settings, queryFn: settingsApi.get });
}

export function useUpdateSettings(silent = false) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsPatch) => settingsApi.update(patch),
    meta: silent ? { silent: true } : undefined,    // Сервер возвращает полные настройки — сразу кладём их в кэш
    onSuccess: (settings) => queryClient.setQueryData(keys.settings, settings),
  });
}

export function useSearch(query: string) {
  return useQuery({
    queryKey: keys.search(query),
    queryFn: () => searchApi.search(query),
    enabled: query.trim().length > 0,
  });
}

// --- Секретарь ---------------------------------------------------------------

export function useToday(date?: string) {
  const day = date ?? toLocalDate(new Date());
  return useQuery({ queryKey: keys.today(day), queryFn: () => todayApi.get(day) });
}

/** Погода; ошибка «город не выбран» показывается на странице, а не всплывашкой. */
export function useWeather(enabled = true) {
  return useQuery({
    queryKey: keys.weather,
    queryFn: weatherApi.get,
    enabled,
    staleTime: 10 * 60 * 1000,
    retry: 0,
    meta: { silent: true },
  });
}

export function useCitySearch(query: string, enabled = true) {
  return useQuery({
    queryKey: ['cities', query],
    queryFn: () => weatherApi.cities(query),
    enabled: enabled && query.trim().length >= 2,
    staleTime: Infinity,
  });
}

export const useParse = () => useMutation({ mutationFn: quickAddApi.parse });

export const useTelegramTest = () => useMutation({ mutationFn: telegramApi.test });

export const useQuickCreate = () =>
  useChange('all', (input: Parameters<typeof quickAddApi.create>[0]) => quickAddApi.create(input));

export function useReview(date?: string) {
  return useQuery({ queryKey: keys.review(date ?? ''), queryFn: () => reviewApi.get(date) });
}

export function usePlanner(from?: string, to?: string, enabled = true) {
  return useQuery({
    queryKey: keys.planner(from ?? '', to ?? ''),
    queryFn: () => plannerApi.preview(from, to),
    enabled,
  });
}

export const useApplyPlanner = () =>
  useChange('task', (items: Parameters<typeof plannerApi.apply>[0]) => plannerApi.apply(items));

// --- Календарь и копии -------------------------------------------------------

export function useImportCalendar() {
  return useChange('event', calendarApi.import);
}

export function useBackups() {
  return useQuery({ queryKey: keys.backups, queryFn: backupApi.list });
}

export const useCreateBackup = () => useMutation({ mutationFn: backupApi.create });

/** Импорт копии заменяет все данные — после него обновляется всё. */
export function useImportBackup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: unknown) => backupApi.import(payload),
    onSuccess: () => invalidateType(queryClient, 'all'),
  });
}

// --- Ассистент (LLM) ---------------------------------------------------------

export const useLlmTest = () => useMutation({ mutationFn: llmApi.test });

export function useAssistantThreads() {
  return useQuery({ queryKey: keys.assistantThreads, queryFn: assistantApi.threads });
}

export function useAssistantThread(id: string | null) {
  return useQuery({
    queryKey: keys.assistantThread(id ?? ''),
    queryFn: () => assistantApi.thread(id ?? ''),
    enabled: Boolean(id),
  });
}

export function useCreateAssistantThread() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (title?: string) => assistantApi.createThread(title),
    onSuccess: (thread) => {
      queryClient.setQueryData(keys.assistantThread(thread.id), { thread, messages: [] });
      void queryClient.invalidateQueries({ queryKey: keys.assistantThreads });
    },
  });
}

export function useDeleteAssistantThread() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => assistantApi.removeThread(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: keys.assistantThread(id) });
      void queryClient.invalidateQueries({ queryKey: keys.assistantThreads });
    },
  });
}

/** Протокол встречи по заметкам; данные не меняет — задачи создаются отдельно. */
export const useMinutes = () => useMutation({ mutationFn: assistantApi.minutes });
