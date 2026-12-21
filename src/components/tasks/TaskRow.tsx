import { Inbox } from 'lucide-react';
import type { Task } from '@shared/types';
import { DueLabel, ProjectDot, RepeatBadge, TagChips, TaskCheckbox } from './TaskBits';
import { cn } from '@/lib/cn';
import { ru } from '@/i18n/ru';

interface TaskRowProps {
  task: Task;
  /** Цвет и название проекта — показываются под заголовком */
  project?: { title: string; color: string } | null;
  onOpen: (task: Task) => void;
  /** Включает флажок группового выбора */
  selectable?: boolean;
  selected?: boolean;
  onSelect?: (task: Task, selected: boolean) => void;
  className?: string;
}

/** Одна строка в списке задач. */
export function TaskRow({ task, project, onOpen, selectable = false, selected = false, onSelect, className }: TaskRowProps) {
  const closed = task.status === 'done' || task.status === 'cancelled';

  return (
    <div
      className={cn(
        'group flex items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted/60',
        selected && 'bg-accent/60 hover:bg-accent/60',
        className,
      )}
    >
      {selectable && (
        <input
          type="checkbox"
          checked={selected}
          aria-label={ru.tasks.select}
          onChange={(event) => onSelect?.(task, event.target.checked)}
          onClick={(event) => event.stopPropagation()}
          className="mt-1 h-4 w-4 shrink-0 accent-primary"
        />
      )}
      <TaskCheckbox task={task} className="mt-0.5" />
      <button
        type="button"
        onClick={() => onOpen(task)}
        className="min-w-0 flex-1 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-1.5">
          <span className={cn('truncate text-sm', closed && 'text-muted-foreground line-through')}>{task.title}</span>
          {task.inbox && (
            <span title={ru.tasks.groupInbox} className="inline-flex shrink-0 text-muted-foreground">
              <Inbox size={12} aria-label={ru.tasks.groupInbox} />
            </span>
          )}
          <RepeatBadge task={task} />
        </span>
        {(project || task.tags.length > 0 || task.dueDate !== null || task.scheduledStart !== null) && (
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {project && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <ProjectDot color={project.color} size={7} />
                {project.title}
              </span>
            )}
            <DueLabel task={task} />
            <TagChips tags={task.tags} />
          </span>
        )}
      </button>
    </div>
  );
}
