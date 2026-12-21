import { CalendarDays, Check, Clock, Repeat } from 'lucide-react';
import { PROJECT_COLOR_HEX } from '@shared/constants';
import { describeRRule } from '@shared/recurrence';
import type { Priority, Tag, Task } from '@shared/types';
import { formatDayLabel, formatDateTime, today } from '@/lib/dates';
import { ru } from '@/i18n/ru';
import { useToggleTask } from '@/lib/queries';
import { cn } from '@/lib/cn';

/** Обводка кружка задачи — цвет приоритета. */
const RING: Record<Priority, string> = {
  3: 'border-red-500 dark:border-red-400',
  2: 'border-amber-500 dark:border-amber-400',
  1: 'border-sky-500 dark:border-sky-400',
  0: 'border-muted-foreground/40',
};

interface TaskCheckboxProps {
  task: Pick<Task, 'id' | 'status' | 'priority' | 'occurrenceDate'>;
  size?: number;
  className?: string;
}

/** Кружок слева от задачи: щелчок завершает задачу или возвращает её в работу. */
export function TaskCheckbox({ task, size = 18, className }: TaskCheckboxProps) {
  const toggle = useToggleTask();
  const done = task.status === 'done';

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? ru.tasks.reopen : ru.tasks.completed}
      disabled={toggle.isPending}
      onClick={(event) => {
        event.stopPropagation();
        toggle.mutate({ task: { id: task.id, occurrenceDate: task.occurrenceDate }, done: !done });
      }}
      style={{ width: size, height: size }}
      className={cn(
        'group flex shrink-0 items-center justify-center rounded-full border-2 bg-background transition-colors disabled:opacity-50',
        done ? 'border-primary bg-primary text-primary-foreground' : RING[task.priority],
        className,
      )}
    >
      <Check
        size={Math.round(size * 0.66)}
        strokeWidth={3}
        className={cn(!done && 'opacity-0 transition-opacity group-hover:opacity-50')}
      />
    </button>
  );
}

export function ProjectDot({ color, size = 8, className }: { color?: string | null; size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block shrink-0 rounded-full', className)}
      style={{ width: size, height: size, backgroundColor: PROJECT_COLOR_HEX[color ?? ''] ?? '#6366f1' }}
    />
  );
}

export function TagChips({ tags, className }: { tags: ReadonlyArray<Tag>; className?: string }) {
  if (tags.length === 0) return null;
  return (
    <>
      {tags.map((tag) => (
        <span key={tag.id} className={cn('rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground', className)}>
          #{tag.name}
        </span>
      ))}
    </>
  );
}

/** Значок повторяющейся задачи; всплывающая подсказка — описание повтора. */
export function RepeatBadge({ task, className }: { task: Pick<Task, 'rrule' | 'dueDate'>; className?: string }) {
  if (!task.rrule) return null;
  const label = describeRRule(task.rrule, task.dueDate);
  return (
    <span title={label} className={cn('inline-flex shrink-0 text-muted-foreground', className)}>
      <Repeat size={12} aria-label={label} />
    </span>
  );
}

/** Срок задачи: «Сегодня, 15:00». Просроченный выделен красным. */
export function DueLabel({ task, className }: { task: Task; className?: string }) {
  const closed = task.status === 'done' || task.status === 'cancelled';

  if (task.dueDate === null) {
    if (!task.scheduledStart) return null;
    return (
      <span className={cn('inline-flex items-center gap-1 text-xs text-muted-foreground', className)}>
        <Clock size={12} />
        {formatDateTime(task.scheduledStart)}
      </span>
    );
  }

  const overdue = !closed && task.dueDate < today();
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-xs',
        overdue ? 'font-medium text-destructive' : 'text-muted-foreground',
        className,
      )}
    >
      <CalendarDays size={12} />
      {[formatDayLabel(task.dueDate), task.dueTime].filter(Boolean).join(', ')}
    </span>
  );
}
