import { toLocalDate } from '@shared/recurrence';
import type { DateString, Task, TaskStatus } from '@shared/types';
import { ru } from '@/i18n/ru';

export type TaskGroupKey = 'overdue' | 'today' | 'upcoming' | 'inbox' | 'someday';

const GROUP_ORDER: ReadonlyArray<TaskGroupKey> = ['overdue', 'today', 'upcoming', 'inbox', 'someday'];

export const GROUP_TITLES: Record<TaskGroupKey, string> = {
  overdue: ru.tasks.groupOverdue,
  today: ru.tasks.groupToday,
  upcoming: ru.tasks.groupUpcoming,
  inbox: ru.tasks.groupInbox,
  someday: ru.tasks.groupSomeday,
};

export interface TaskGroup {
  key: TaskGroupKey;
  title: string;
  tasks: Task[];
}

/** Группа, в которой показывается задача: входящие, просроченные, сегодня, предстоящие, когда-нибудь. */
export function groupOf(task: Task, todayDate: DateString): TaskGroupKey {
  if (task.inbox) return 'inbox';
  const day = task.dueDate ?? (task.scheduledStart ? toLocalDate(new Date(task.scheduledStart)) : null);
  if (day === null) return 'someday';
  if (day < todayDate) return 'overdue';
  return day === todayDate ? 'today' : 'upcoming';
}

/** Сначала высокий приоритет, затем ранний срок; при равенстве — порядок, заданный перетаскиванием. */
export function sortTasks(a: Task, b: Task): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  const dateA = `${a.dueDate ?? ''} ${a.dueTime ?? ''}`;
  const dateB = `${b.dueDate ?? ''} ${b.dueTime ?? ''}`;
  if (dateA !== dateB) return dateA < dateB ? -1 : 1;
  return a.position - b.position;
}

export function groupTasks(tasks: ReadonlyArray<Task>, todayDate: DateString): TaskGroup[] {
  const buckets = new Map<TaskGroupKey, Task[]>();
  for (const task of tasks) {
    const key = groupOf(task, todayDate);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(task);
    else buckets.set(key, [task]);
  }
  return GROUP_ORDER.filter((key) => buckets.has(key)).map((key) => ({
    key,
    title: GROUP_TITLES[key],
    tasks: (buckets.get(key) ?? []).sort(sortTasks),
  }));
}

/** Колонки доски задач. */
export const KANBAN_COLUMNS: ReadonlyArray<{ status: TaskStatus; label: string }> = [
  { status: 'todo', label: ru.tasks.columnTodo },
  { status: 'doing', label: ru.tasks.columnDoing },
  { status: 'done', label: ru.tasks.columnDone },
];
