import { z } from 'zod';
import { graphemeLength, isValidDateString, isValidIso } from './validate';

// Сообщения об ошибках по умолчанию — на русском: их видит пользователь в форме
z.config(z.locales.ru());

const idString = z.string().min(1).max(64);
const dateString = z.string({ error: 'Некорректная дата (ожидается ГГГГ-ММ-ДД)' }).refine(isValidDateString, 'Некорректная дата (ожидается ГГГГ-ММ-ДД)');
const timeString = z.string({ error: 'Некорректное время (ожидается ЧЧ:ММ)' }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Некорректное время (ожидается ЧЧ:ММ)');
const isoString = z.string({ error: 'Некорректные дата и время' }).refine(isValidIso, 'Некорректные дата и время');
const dateOrIso = z
  .string({ error: 'Некорректная дата или время' })
  .refine((v) => isValidDateString(v) || isValidIso(v), 'Некорректная дата или время');
const title = (max: number) =>
  z
    .string({ error: 'Укажите название' })
    .trim()
    .min(1, 'Укажите название')
    .max(max, `Слишком длинное название — не больше ${max} символов`);
const prioritySchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const tagNames = z.array(z.string().trim().min(1).max(40)).max(20);
const rruleSchema = z.string().max(200).nullable();

export const taskStatusSchema = z.enum(['todo', 'doing', 'done', 'cancelled']);

const taskFields = {
  description: z.string().max(20000).optional(),
  projectId: idString.nullable().optional(),
  status: taskStatusSchema.optional(),
  priority: prioritySchema.optional(),
  dueDate: dateString.nullable().optional(),
  dueTime: timeString.nullable().optional(),
  scheduledStart: isoString.nullable().optional(),
  scheduledEnd: isoString.nullable().optional(),
  estimateMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  parentId: idString.nullable().optional(),
  rrule: rruleSchema.optional(),
  inbox: z.boolean().optional(),
  tags: tagNames.optional(),
};

export const taskCreateSchema = z.object({ title: title(300), ...taskFields });
/** occurrenceDate + scope=one — правка только одного повтора серии; scope=all — вся серия. */
export const taskUpdateSchema = z
  .object({
    title: title(300).optional(),
    ...taskFields,
    occurrenceDate: dateString.optional(),
    scope: z.enum(['one', 'all']).optional(),
  });
export type TaskCreateInput = z.infer<typeof taskCreateSchema>;
export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;

export const completeTaskSchema = z.object({ occurrenceDate: dateString.optional() });
export const reorderTasksSchema = z.object({
  columns: z
    .array(
      z.object({
        status: taskStatusSchema.optional(),
        projectId: idString.nullable().optional(),
        ids: z.array(idString),
      }),
    )
    .min(1),
});
export const batchTasksSchema = z.object({
  ids: z.array(idString).min(1).max(500),
  action: z.enum(['complete', 'uncomplete', 'delete', 'restore', 'update']),
  patch: taskUpdateSchema.optional(),
});

export const projectCreateSchema = z.object({
  title: title(200),
  description: z.string().max(5000).optional(),
  color: z.string().min(1).max(40).optional(),
  status: z.enum(['active', 'paused', 'done', 'archived']).optional(),
  deadline: dateString.nullable().optional(),
});
export const projectUpdateSchema = projectCreateSchema.partial();
/** Новый порядок проектов в списке (сверху вниз). */
export const reorderProjectsSchema = z.object({ ids: z.array(idString).min(1).max(1000) });
export type ProjectCreateInput = z.infer<typeof projectCreateSchema>;
export type ProjectUpdateInput = z.infer<typeof projectUpdateSchema>;

const participantSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().max(60).optional(),
  contact: z.string().trim().max(200).nullable().optional(),
});

const eventFields = {
  kind: z.enum(['event', 'meeting']).optional(),
  description: z.string().max(20000).optional(),
  location: z.string().trim().max(300).nullable().optional(),
  videoUrl: z.string().trim().max(2000).nullable().optional(),
  allDay: z.boolean().optional(),
  projectId: idString.nullable().optional(),
  rrule: rruleSchema.optional(),
  reminders: z.array(z.number().int().min(0).max(44640)).max(10).optional(),
  participants: z.array(participantSchema).max(50).optional(),
  agenda: z.string().max(20000).optional(),
  status: z.enum(['planned', 'done', 'cancelled']).optional(),
  tags: tagNames.optional(),
};

export const eventCreateSchema = z.object({
  title: title(300),
  startAt: dateOrIso,
  endAt: dateOrIso,
  ...eventFields,
});
/** occurrenceStart — исходное начало повтора серии; scope=one — только этот повтор, scope=all — вся серия. */
export const eventUpdateSchema = z
  .object({
    title: title(300).optional(),
    startAt: dateOrIso.optional(),
    endAt: dateOrIso.optional(),
    occurrenceStart: z.string().min(1).max(64).optional(),
    ...eventFields,
  })
  .extend({ scope: z.enum(['one', 'all']).optional() });
export type EventCreateInput = z.infer<typeof eventCreateSchema>;
export type EventUpdateInput = z.infer<typeof eventUpdateSchema>;

export const noteCreateSchema = z.object({
  title: z.string().trim().max(300).optional(),
  body: z.string().max(500000).optional(),
  projectId: idString.nullable().optional(),
  pinned: z.boolean().optional(),
  inbox: z.boolean().optional(),
  tags: tagNames.optional(),
});
export const noteUpdateSchema = noteCreateSchema;
export type NoteCreateInput = z.infer<typeof noteCreateSchema>;
export type NoteUpdateInput = z.infer<typeof noteUpdateSchema>;

export const habitCreateSchema = z.object({
  title: title(200),
  emoji: z
    .string()
    .refine((v) => graphemeLength(v) <= 8, 'Слишком длинное эмодзи — не больше 8 символов')
    .nullable()
    .optional(),
  color: z.string().max(40).nullable().optional(),
  weekDays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
  targetPerWeek: z.number().int().min(1).max(7).nullable().optional(),
});
/** archived — отдельный переключатель: убрать привычку в архив или вернуть. */
export const habitUpdateSchema = habitCreateSchema.partial().extend({ archived: z.boolean().optional() });
export type HabitCreateInput = z.infer<typeof habitCreateSchema>;
export type HabitUpdateInput = z.infer<typeof habitUpdateSchema>;
export const habitCheckSchema = z.object({ date: dateString.optional() });

export const pomodoroSessionSchema = z.object({
  taskId: idString.nullable().optional(),
  kind: z.enum(['focus', 'short', 'long']),
  startedAt: isoString,
  endedAt: isoString,
});

const linkTypeSchema = z.enum(['task', 'event', 'note', 'project']);
export const linkSchema = z.object({
  itemType: linkTypeSchema,
  itemId: idString,
  linkedType: linkTypeSchema,
  linkedId: idString,
});
export const linkQuerySchema = z.object({ type: linkTypeSchema, id: idString });

export const parseSchema = z.object({
  text: z.string().trim().min(1, 'Введите текст').max(2000),
  now: isoString.optional(),
});

export const quickCreateSchema = z.object({
  kind: z.enum(['task', 'event', 'note']),
  title: title(300),
  startAt: isoString.nullable().optional(),
  endAt: isoString.nullable().optional(),
  allDay: z.boolean().optional(),
  dayDate: dateString.nullable().optional(),
  /** true — встреча, false — обычное событие */
  meeting: z.boolean().optional(),
  dueDate: dateString.nullable().optional(),
  dueTime: timeString.nullable().optional(),
  estimateMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  priority: prioritySchema.optional(),
  rrule: rruleSchema.optional(),
  projectTitle: z.string().trim().max(200).nullable().optional(),
  /** id существующего проекта; если он указан, projectTitle игнорируется */
  projectId: idString.nullable().optional(),
  tags: tagNames.optional(),
  location: z.string().trim().max(300).nullable().optional(),
  videoUrl: z.string().trim().max(2000).nullable().optional(),
  body: z.string().max(100000).optional(),
  description: z.string().max(20000).optional(),
});
export type QuickCreateInput = z.infer<typeof quickCreateSchema>;

export const autoPlanApplySchema = z.object({
  items: z.array(z.object({ taskId: idString, start: isoString, end: isoString })).min(1),
});

/** Проверка Telegram: можно передать ещё не сохранённые токен и chat_id. */
export const telegramTestSchema = z.object({
  botToken: z.string().trim().max(200).optional(),
  chatId: z.string().trim().max(64).optional(),
});

/** Проверка соединения с LLM: незаполненные поля берутся из сохранённых настроек. */
export const llmTestSchema = z.object({
  provider: z.string().trim().max(40).optional(),
  baseUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || /^https?:\/\/.+/i.test(v), 'Адрес должен начинаться с http:// или https://')
    .optional(),
  apiKey: z.string().max(1000).optional(),
  model: z.string().trim().max(200).optional(),
});
export type LlmTestInput = z.infer<typeof llmTestSchema>;

export const threadCreateSchema = z.object({ title: z.string().trim().max(200).optional() });
export const chatSchema = z.object({ message: z.string().trim().min(1).max(8000) });
export const minutesSchema = z.object({
  text: z.string().trim().min(1).max(60000),
  eventTitle: z.string().max(300).optional(),
  eventStart: isoString.optional(),
  participants: z.array(z.string().max(120)).max(50).optional(),
});
export type MinutesInput = z.infer<typeof minutesSchema>;

export const importBackupSchema = z.object({
  version: z.number().int(),
  exportedAt: isoString,
  data: z.record(z.string(), z.unknown()),
});

// --- Настройки ---------------------------------------------------------------

const httpUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https?:\/\/.+/i.test(v), 'Адрес должен начинаться с http:// или https://');

const citySchema = z.object({
  id: z.number().int().optional(),
  name: z.string().trim().min(1).max(120),
  country: z.string().max(120).nullable().optional(),
  admin1: z.string().max(120).nullable().optional(),
  latitude: z.number(),
  longitude: z.number(),
});

/** Частичное обновление настроек: присылаются только изменённые поля. */
export const settingsPatchSchema = z.object({
  userName: z.string().trim().max(80, 'Слишком длинное имя').optional(),
  city: citySchema.nullable().optional(),
  workDays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  workStart: timeString.optional(),
  workEnd: timeString.optional(),
  defaultReminders: z.array(z.number().int().min(0).max(44640)).max(10).optional(),
  onboardingDone: z.boolean().optional(),
  llm: z
    .object({
      provider: z.string().trim().max(40).optional(),
      baseUrl: httpUrl.optional(),
      model: z.string().trim().max(200).optional(),
      apiKey: z.string().max(1000).optional(),
      systemPrompt: z.string().max(8000).optional(),
      temperature: z.number().min(0).max(2).optional(),
    })
    .optional(),
  telegram: z
    .object({
      enabled: z.boolean().optional(),
      botToken: z.string().trim().max(200).optional(),
      chatId: z.string().trim().max(64).optional(),
      proxyUrl: httpUrl.optional(),
      dailyBriefing: z.boolean().optional(),
      briefingTime: timeString.optional(),
      remindEvents: z.boolean().optional(),
      remindTasks: z.boolean().optional(),
    })
    .optional(),
});
export type SettingsPatch = z.output<typeof settingsPatchSchema>;
