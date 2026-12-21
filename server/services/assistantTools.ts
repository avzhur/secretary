import { addDays, format, parse } from 'date-fns';
import { z } from 'zod';
import type { AppContext } from '../lib/context';
import { ApiError } from '../lib/http';
import { weatherInfo } from '../../shared/constants';
import {
  eventCreateSchema,
  eventUpdateSchema,
  noteCreateSchema,
  projectCreateSchema,
  taskCreateSchema,
  taskUpdateSchema,
} from '../../shared/schemas';
import type {
  DateString,
  EventItem,
  Task,
  TaskStatus,
  ToolCallLink,
  ToolCallRecord,
  ToolChangeType,
} from '../../shared/types';
import { toLocalDate } from '../../shared/recurrence';
import { isValidDateString } from '../../shared/validate';
import { createEvent, listEvents, updateEvent } from './events';
import { getHabit, listHabits, toggleCheck } from './habits';
import { createNote, listNotes, noteTitle } from './notes';
import { autoPlan } from './planner';
import { createProject, listProjects } from './projects';
import { getSettings, todayLocal } from './settings';
import { completeTask, createTask, listTasks, updateTask } from './tasks';
import { getWeather } from './weather';

/** Описание инструмента в формате OpenAI function calling. */
export interface AssistantToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ToolOutcome {
  ok: boolean;
  summary: string;
  links: ToolCallLink[];
  data: unknown;
  changed?: ToolChangeType;
}

export interface AssistantToolRunOptions {
  fetchFn?: typeof fetch;
}

const dateField = z.string().refine(isValidDateString, 'Некорректная дата (ожидается ГГГГ-ММ-ДД)');
const idField = z.string().min(1).max(64);

const fail = (summary: string, data: unknown = null): ToolOutcome => ({ ok: false, summary, links: [], data });
const done = (summary: string, data: unknown, links: ToolCallLink[] = [], changed?: ToolChangeType): ToolOutcome => ({
  ok: true,
  summary,
  links,
  data,
  ...(changed ? { changed } : {}),
});

function addLocalDays(date: DateString, days: number): DateString {
  return format(addDays(parse(date, 'yyyy-MM-dd', new Date()), days), 'yyyy-MM-dd');
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.map(String).join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join('; ');
}

function isoDate(iso: string): DateString {
  return toLocalDate(new Date(iso));
}

function eventLink(event: Pick<EventItem, 'startAt' | 'allDay'>): ToolCallLink {
  const date = event.allDay ? event.startAt : isoDate(event.startAt);
  return { label: 'Открыть в календаре', href: `/calendar?view=day&date=${date}` };
}

function taskLink(task: Pick<Task, 'id'>): ToolCallLink {
  return { label: 'Открыть задачу', href: `/tasks?open=${task.id}` };
}

function taskData(task: Task) {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    dueTime: task.dueTime,
    scheduledStart: task.scheduledStart,
    scheduledEnd: task.scheduledEnd,
    projectId: task.projectId,
    inbox: task.inbox,
    tags: task.tags.map((tag) => tag.name),
  };
}

// --- Аргументы инструментов (Zod) --------------------------------------------

const listEventsArgs = z.object({
  from: dateField.optional(),
  to: dateField.optional(),
  kind: z.enum(['event', 'meeting']).optional(),
});

const createEventArgs = eventCreateSchema;
const updateEventArgs = eventUpdateSchema.extend({ id: idField });

const listTasksArgs = z.object({
  status: z.enum(['active', 'done', 'all']).optional(),
  projectId: idField.optional(),
  search: z.string().max(200).optional(),
  from: dateField.optional(),
  to: dateField.optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

const createTaskArgs = taskCreateSchema;
const updateTaskArgs = taskUpdateSchema.extend({ id: idField });
const completeTaskArgs = z.object({ id: idField, occurrenceDate: dateField.optional() });

const listProjectsArgs = z.object({ includeArchived: z.boolean().optional() });
const createProjectArgs = projectCreateSchema;

const listNotesArgs = z.object({
  search: z.string().max(200).optional(),
  projectId: idField.optional(),
  pinned: z.boolean().optional(),
  inbox: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
const createNoteArgs = noteCreateSchema;

const weatherArgs = z.object({});
const listHabitsArgs = z.object({ includeArchived: z.boolean().optional() });
const checkHabitArgs = z
  .object({
    id: idField.optional(),
    title: z.string().trim().min(1).max(200).optional(),
    date: dateField.optional(),
    checked: z.boolean().optional(),
  })
  .refine((value) => Boolean(value.id || value.title), { message: 'Укажите id или название привычки' });

const inboxArgs = z.object({ limit: z.number().int().min(1).max(100).optional() });

const autoPlanArgs = z.object({ from: dateField.optional(), to: dateField.optional() });

// --- Обработчики инструментов ------------------------------------------------

type ToolHandler = (
  ctx: AppContext,
  args: unknown,
  options: AssistantToolRunOptions,
) => Promise<ToolOutcome> | ToolOutcome;

/** Разбирает аргументы по Zod-схеме и передаёт обработчику уже проверенные данные. */
function withSchema<T>(
  schema: z.ZodType<T>,
  fn: (ctx: AppContext, args: T, options: AssistantToolRunOptions) => Promise<ToolOutcome> | ToolOutcome,
): ToolHandler {
  return async (ctx, rawArgs, options) => {
    const parsed = schema.safeParse(rawArgs);
    if (!parsed.success) return fail(`Неверные аргументы: ${formatIssues(parsed.error)}`);
    return fn(ctx, parsed.data, options);
  };
}

const HANDLERS: Record<string, ToolHandler> = {
  list_events: withSchema(listEventsArgs, (ctx, args) => {
    const from = args.from ?? todayLocal();
    const to = args.to ?? addLocalDays(from, 7);
    if (from > to) return fail('Дата начала позже даты конца');
    const events = listEvents(ctx.db, { from, to, kind: args.kind }).slice(0, 50);
    const items = events.map((event) => ({
      id: event.id,
      title: event.title,
      kind: event.kind,
      startAt: event.startAt,
      endAt: event.endAt,
      allDay: event.allDay,
      location: event.location,
      projectId: event.projectId,
      status: event.status,
    }));
    return done(items.length ? `Найдено событий: ${items.length}` : 'Событий не найдено', { from, to, events: items });
  }),

  create_event: withSchema(createEventArgs, (ctx, args) => {
    const event = createEvent(ctx.db, args, getSettings(ctx.db).defaultReminders);
    const label = event.kind === 'meeting' ? `Создана встреча «${event.title}»` : `Создано событие «${event.title}»`;
    return done(
      label,
      { id: event.id, title: event.title, kind: event.kind, startAt: event.startAt, endAt: event.endAt, allDay: event.allDay },
      [eventLink(event)],
      'event',
    );
  }),

  update_event: withSchema(updateEventArgs, (ctx, args) => {
    const { id, ...patch } = args;
    const event = updateEvent(ctx.db, id, patch);
    if (!event) return fail('Событие не найдено');
    const label = event.kind === 'meeting' ? `Обновлена встреча «${event.title}»` : `Обновлено событие «${event.title}»`;
    return done(
      label,
      { id: event.id, title: event.title, startAt: event.startAt, endAt: event.endAt, allDay: event.allDay },
      [eventLink(event)],
      'event',
    );
  }),

  list_tasks: withSchema(listTasksArgs, (ctx, args) => {
    const statuses: TaskStatus[] =
      args.status === 'done' ? ['done'] : args.status === 'all' ? ['todo', 'doing', 'done', 'cancelled'] : ['todo', 'doing'];
    let from = args.from;
    let to = args.to;
    if (from || to) {
      from = from ?? todayLocal();
      to = to ?? addLocalDays(from, 7);
      if (from > to) return fail('Дата начала позже даты конца');
    }
    const limit = args.limit ?? 50;
    const tasks = listTasks(ctx.db, {
      statuses,
      projectId: args.projectId,
      search: args.search,
      from,
      to,
    }).slice(0, limit);
    return done(tasks.length ? `Найдено задач: ${tasks.length}` : 'Задач не найдено', {
      tasks: tasks.map(taskData),
    });
  }),

  create_task: withSchema(createTaskArgs, (ctx, args) => {
    const task = createTask(ctx.db, args);
    return done(`Создана задача «${task.title}»`, taskData(task), [taskLink(task)], 'task');
  }),

  update_task: withSchema(updateTaskArgs, (ctx, args) => {
    const { id, ...patch } = args;
    const task = updateTask(ctx.db, id, patch);
    if (!task) return fail('Задача не найдена');
    return done(`Изменена задача «${task.title}»`, taskData(task), [taskLink(task)], 'task');
  }),

  complete_task: withSchema(completeTaskArgs, (ctx, args) => {
    const task = completeTask(ctx.db, args.id, args.occurrenceDate);
    if (!task) return fail('Задача не найдена');
    return done(`Задача «${task.title}» выполнена`, taskData(task), [taskLink(task)], 'task');
  }),

  list_projects: withSchema(listProjectsArgs, (ctx, args) => {
    const projects = listProjects(ctx.db, { includeArchived: args.includeArchived });
    const items = projects.slice(0, 50).map((project) => ({
      id: project.id,
      title: project.title,
      status: project.status,
      deadline: project.deadline,
      description: clip(project.description, 300),
    }));
    return done(items.length ? `Проектов: ${items.length}` : 'Проектов нет', { projects: items });
  }),

  create_project: withSchema(createProjectArgs, (ctx, args) => {
    const project = createProject(ctx.db, args);
    return done(
      `Создан проект «${project.title}»`,
      { id: project.id, title: project.title, status: project.status, deadline: project.deadline },
      [{ label: 'Открыть проект', href: `/projects/${project.id}` }],
      'project',
    );
  }),

  list_notes: withSchema(listNotesArgs, (ctx, args) => {
    const limit = args.limit ?? 30;
    const notes = listNotes(ctx.db, {
      search: args.search,
      projectId: args.projectId,
      pinned: args.pinned,
      inbox: args.inbox,
    }).slice(0, limit);
    const items = notes.map((note) => ({
      id: note.id,
      title: noteTitle(note.title, note.body),
      projectId: note.projectId,
      pinned: note.pinned,
      inbox: note.inbox,
      updatedAt: note.updatedAt,
      excerpt: clip(note.body, 300),
    }));
    return done(items.length ? `Найдено заметок: ${items.length}` : 'Заметок не найдено', { notes: items });
  }),

  create_note: withSchema(createNoteArgs, (ctx, args) => {
    const note = createNote(ctx.db, args);
    const title = noteTitle(note.title, note.body);
    return done(
      `Создана заметка «${title}»`,
      { id: note.id, title, projectId: note.projectId },
      [{ label: 'Открыть заметку', href: `/notes/${note.id}` }],
      'note',
    );
  }),

  get_weather: withSchema(weatherArgs, async (ctx, _args, options) => {
    const { city } = getSettings(ctx.db);
    if (!city) return fail('Город не выбран в настройках');
    const weather = await getWeather(ctx.db, city, ctx.log, options.fetchFn ?? fetch);
    const condition = weatherInfo(weather.current.weatherCode).label;
    const daily = weather.daily.time.map((date, index) => ({
      date,
      condition: weatherInfo(weather.daily.weatherCode[index] ?? 0).label,
      tempMin: weather.daily.tempMin[index],
      tempMax: weather.daily.tempMax[index],
      precipitationProbability: weather.daily.precipitationProbability[index],
    }));
    const data = {
      city: city.name,
      stale: weather.stale,
      current: {
        time: weather.current.time,
        temperature: weather.current.temperature,
        apparentTemperature: weather.current.apparentTemperature,
        humidity: weather.current.humidity,
        windSpeed: weather.current.windSpeed,
        precipitation: weather.current.precipitation,
        condition,
        isDay: weather.current.isDay,
      },
      daily,
    };
    const summary = `Погода в ${city.name}: ${Math.round(weather.current.temperature)}°, ${condition}${
      weather.stale ? ' (сохранённые данные)' : ''
    }`;
    return done(summary, data);
  }),

  list_habits: withSchema(listHabitsArgs, (ctx, args) => {
    const today = todayLocal();
    const weekAgo = addLocalDays(today, -6);
    const habits = listHabits(ctx.db, { includeArchived: args.includeArchived });
    const items = habits.map((habit) => ({
      id: habit.id,
      title: habit.title,
      emoji: habit.emoji,
      weekDays: habit.weekDays,
      targetPerWeek: habit.targetPerWeek,
      streak: habit.streak,
      checkedToday: habit.checks.includes(today),
      recentChecks: habit.checks.filter((date) => date >= weekAgo),
      archived: habit.archivedAt !== null,
    }));
    return done(items.length ? `Привычек: ${items.length}` : 'Привычек нет', { today, habits: items });
  }),

  check_habit: withSchema(checkHabitArgs, (ctx, args) => {
    let habit = args.id ? getHabit(ctx.db, args.id) : null;
    if (!habit && args.title) {
      const wanted = args.title.trim().toLowerCase();
      const all = listHabits(ctx.db, { includeArchived: true });
      habit = all.find((item) => item.title.trim().toLowerCase() === wanted) ??
        all.find((item) => item.title.trim().toLowerCase().includes(wanted)) ??
        null;
    }
    if (!habit) return fail('Привычка не найдена');
    const date = args.date ?? todayLocal();
    const checked = toggleCheck(ctx.db, habit.id, date, args.checked);
    const action = checked ? 'Отмечена привычка' : 'Снята отметка с привычки';
    return done(
      `${action} «${habit.title}» (${date})`,
      { habitId: habit.id, title: habit.title, date, checked },
      [{ label: 'Открыть «Сегодня»', href: '/' }],
      'habit',
    );
  }),

  get_inbox: withSchema(inboxArgs, (ctx, args) => {
    const limit = args.limit ?? 20;
    const tasks = listTasks(ctx.db, { inbox: true }).slice(0, limit);
    const notes = listNotes(ctx.db, { inbox: true }).slice(0, limit);
    const summary =
      tasks.length + notes.length === 0
        ? 'Входящие пусты'
        : `Во входящих: задач ${tasks.length}, заметок ${notes.length}`;
    return done(
      summary,
      {
        tasks: tasks.map(taskData),
        notes: notes.map((note) => ({ id: note.id, title: noteTitle(note.title, note.body), updatedAt: note.updatedAt })),
      },
      [
        { label: 'Задачи во входящих', href: '/tasks?scope=inbox' },
        { label: 'Заметки во входящих', href: '/notes?filter=inbox' },
      ],
    );
  }),

  auto_plan: withSchema(autoPlanArgs, (ctx, args) => {
    const from = args.from ?? todayLocal();
    const to = args.to ?? addLocalDays(from, 6);
    if (from > to) return fail('Дата начала позже даты конца');
    const result = autoPlan(ctx.db, from, to);
    const summary = `Предварительное расписание (${from} — ${to}): расставлено ${result.placed.length}, не поместилось ${result.unplaced.length}`;
    return done(summary, {
      from,
      to,
      preview: true,
      note: 'Это только предварительный просмотр — изменения не сохранены.',
      days: result.days,
      placed: result.placed,
      unplaced: result.unplaced,
    });
  }),
};

// --- Описания инструментов для модели ----------------------------------------

const taskFieldsSchema = {
  description: { type: 'string', description: 'Описание задачи' },
  projectId: { type: 'string', description: 'id проекта из list_projects' },
  priority: { type: 'integer', enum: [0, 1, 2, 3], description: '0 — нет, 1 — низкий, 2 — средний, 3 — высокий' },
  dueDate: { type: 'string', description: 'Срок, дата ГГГГ-ММ-ДД' },
  dueTime: { type: 'string', description: 'Время срока, ЧЧ:ММ' },
  scheduledStart: { type: 'string', description: 'Начало тайм-блока, ISO 8601 с часовым поясом' },
  scheduledEnd: { type: 'string', description: 'Конец тайм-блока, ISO 8601 с часовым поясом' },
  estimateMinutes: { type: 'integer', minimum: 0, maximum: 1440, description: 'Оценка в минутах' },
  tags: { type: 'array', items: { type: 'string' }, description: 'Метки' },
};

const eventFieldsSchema = {
  kind: { type: 'string', enum: ['event', 'meeting'], description: 'Событие или встреча' },
  description: { type: 'string', description: 'Описание' },
  location: { type: 'string', description: 'Место' },
  videoUrl: { type: 'string', description: 'Ссылка на звонок' },
  allDay: { type: 'boolean', description: 'Событие на весь день' },
  projectId: { type: 'string', description: 'id проекта' },
  rrule: { type: 'string', description: 'Правило повторения RRULE, например FREQ=WEEKLY;BYDAY=MO' },
  reminders: { type: 'array', items: { type: 'integer' }, description: 'Напоминания в минутах до начала' },
  agenda: { type: 'string', description: 'Повестка встречи' },
  participants: {
    type: 'array',
    items: {
      type: 'object',
      properties: { name: { type: 'string' }, role: { type: 'string' }, contact: { type: 'string' } },
      required: ['name'],
    },
    description: 'Участники встречи',
  },
  tags: { type: 'array', items: { type: 'string' }, description: 'Метки' },
};

export const ASSISTANT_TOOLS: AssistantToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_events',
      description: 'Список событий и встреч за период. По умолчанию — с сегодняшнего дня на неделю.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Начало периода, ГГГГ-ММ-ДД' },
          to: { type: 'string', description: 'Конец периода, ГГГГ-ММ-ДД' },
          kind: { type: 'string', enum: ['event', 'meeting'], description: 'Только события или только встречи' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_event',
      description: 'Создаёт событие или встречу в календаре.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Название' },
          startAt: { type: 'string', description: 'Начало: ISO 8601 с часовым поясом, для всего дня — дата ГГГГ-ММ-ДД' },
          endAt: { type: 'string', description: 'Конец: ISO 8601 с часовым поясом, для всего дня — дата ГГГГ-ММ-ДД (включительно)' },
          ...eventFieldsSchema,
        },
        required: ['title', 'startAt', 'endAt'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_event',
      description: 'Изменяет существующее событие или встречу по id. Для повтора серии можно указать scope и occurrenceStart.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'id события из list_events' },
          title: { type: 'string' },
          startAt: { type: 'string', description: 'Новое начало: ISO 8601 или ГГГГ-ММ-ДД для всего дня' },
          endAt: { type: 'string', description: 'Новый конец: ISO 8601 или ГГГГ-ММ-ДД для всего дня' },
          ...eventFieldsSchema,
          occurrenceStart: { type: 'string', description: 'Исходное начало повтора для правки одного повторения' },
          scope: { type: 'string', enum: ['one', 'all'], description: 'one — только этот повтор, all — вся серия' },
        },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_tasks',
      description: 'Список задач по статусу, проекту, сроку или тексту.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['active', 'done', 'all'], description: 'active — активные (по умолчанию), done — выполненные, all — все' },
          projectId: { type: 'string', description: 'id проекта' },
          search: { type: 'string', description: 'Поиск по названию и описанию' },
          from: { type: 'string', description: 'Начало периода по сроку/тайм-блоку, ГГГГ-ММ-ДД' },
          to: { type: 'string', description: 'Конец периода, ГГГГ-ММ-ДД' },
          limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Сколько задач вернуть' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_task',
      description: 'Создаёт задачу. Если проект не указан, задача может попасть во входящие.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Название задачи' },
          ...taskFieldsSchema,
          status: { type: 'string', enum: ['todo', 'doing', 'done', 'cancelled'] },
          rrule: { type: 'string', description: 'Повторение RRULE' },
        },
        required: ['title'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_task',
      description: 'Изменяет задачу по id: название, срок, приоритет, проект, статус и другое.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'id задачи из list_tasks' },
          title: { type: 'string' },
          ...taskFieldsSchema,
          status: { type: 'string', enum: ['todo', 'doing', 'done', 'cancelled'] },
          inbox: { type: 'boolean' },
          rrule: { type: 'string' },
          occurrenceDate: { type: 'string', description: 'Дата повтора серии, ГГГГ-ММ-ДД' },
          scope: { type: 'string', enum: ['one', 'all'] },
        },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'complete_task',
      description: 'Отмечает задачу выполненной.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'id задачи' },
          occurrenceDate: { type: 'string', description: 'Для повторяющейся задачи — дата повтора, ГГГГ-ММ-ДД' },
        },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_projects',
      description: 'Список проектов с id, статусом и дедлайном.',
      parameters: {
        type: 'object',
        properties: { includeArchived: { type: 'boolean', description: 'Показать и архивные' } },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_project',
      description: 'Создаёт проект.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Название проекта' },
          description: { type: 'string' },
          color: { type: 'string', description: 'Цвет проекта' },
          deadline: { type: 'string', description: 'Дедлайн, ГГГГ-ММ-ДД' },
        },
        required: ['title'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_notes',
      description: 'Список заметок с поиском и фильтрами.',
      parameters: {
        type: 'object',
        properties: {
          search: { type: 'string', description: 'Поиск по тексту' },
          projectId: { type: 'string', description: 'id проекта' },
          pinned: { type: 'boolean', description: 'Только закреплённые' },
          inbox: { type: 'boolean', description: 'Только во входящих' },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_note',
      description: 'Создаёт заметку в Markdown.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Заголовок' },
          body: { type: 'string', description: 'Текст заметки в Markdown' },
          projectId: { type: 'string', description: 'id проекта' },
          pinned: { type: 'boolean' },
          tags: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_weather',
      description: 'Погода в городе пользователя из настроек: сейчас и на 7 дней вперёд.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_habits',
      description: 'Список привычек с отметками за последнюю неделю и серией.',
      parameters: {
        type: 'object',
        properties: { includeArchived: { type: 'boolean' } },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_habit',
      description: 'Отмечает привычку выполненной за дату или снимает отметку. Укажите id или название привычки.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'id привычки из list_habits' },
          title: { type: 'string', description: 'Название привычки, если id неизвестен' },
          date: { type: 'string', description: 'Дата, ГГГГ-ММ-ДД; по умолчанию сегодня' },
          checked: { type: 'boolean', description: 'true — отметить, false — снять отметку; по умолчанию переключить' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_inbox',
      description: 'Что ждёт разбора во входящих: задачи и заметки.',
      parameters: {
        type: 'object',
        properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'auto_plan',
      description: 'Предварительный просмотр авторасписания задач по свободным слотам. Ничего не сохраняет.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Начало периода, ГГГГ-ММ-ДД; по умолчанию сегодня' },
          to: { type: 'string', description: 'Конец периода, ГГГГ-ММ-ДД; по умолчанию через 6 дней' },
        },
        additionalProperties: false,
      },
    },
  },
];

// --- Выполнение вызова инструмента --------------------------------------------

export interface AssistantToolCallInput {
  id: string;
  name: string;
  arguments: string;
}

export interface AssistantToolCallResult {
  record: ToolCallRecord;
  outcome: ToolOutcome;
  /** Что отправить модели в роли результата инструмента */
  content: string;
}

/** Выполняет инструмент, проверяет аргументы и превращает результат в запись для истории. */
export async function executeAssistantTool(
  ctx: AppContext,
  call: AssistantToolCallInput,
  options: AssistantToolRunOptions = {},
): Promise<AssistantToolCallResult> {
  let rawArgs: unknown = {};
  let parseFailed = false;
  if (call.arguments.trim() !== '') {
    try {
      rawArgs = JSON.parse(call.arguments);
    } catch {
      rawArgs = { raw: call.arguments };
      parseFailed = true;
    }
  }
  let outcome: ToolOutcome;
  if (parseFailed) {
    outcome = fail('Аргументы инструмента — некорректный JSON');
  } else {
    const handler = HANDLERS[call.name];
    if (!handler) {
      outcome = fail(`Неизвестный инструмент: ${call.name}`);
    } else {
      try {
        outcome = await handler(ctx, rawArgs, options);
      } catch (error) {
        const message = error instanceof ApiError ? error.message : 'Не удалось выполнить действие';
        outcome = fail(message);
      }
    }
  }
  if (outcome.ok && outcome.changed) ctx.sse.changed(outcome.changed);

  const argsRecord =
    rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : { value: rawArgs };
  const content = JSON.stringify({
    ok: outcome.ok,
    summary: outcome.summary,
    ...(outcome.ok ? { data: outcome.data } : { error: outcome.summary }),
    ...(outcome.links.length > 0 ? { links: outcome.links } : {}),
  });
  const record: ToolCallRecord = {
    id: call.id,
    name: call.name,
    args: argsRecord,
    result: content.slice(0, 12_000),
    ok: outcome.ok,
    summary: outcome.summary,
    links: outcome.links,
    ...(outcome.changed ? { changed: outcome.changed } : {}),
  };
  return { record, outcome, content };
}
