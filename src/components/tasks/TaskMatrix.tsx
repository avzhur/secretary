import { addDays } from 'date-fns';
import { toLocalDate } from '@shared/recurrence';
import type { Task } from '@shared/types';
import { EmptyState } from '@/components/ui/primitives';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { sortTasks } from '@/lib/taskGroups';
import { TaskRow } from './TaskRow';

/** Срочное — срок в пределах недели (включая просроченное); важное — приоритет средний и выше. */
function isUrgent(task: Task, limit: string): boolean {
  return task.dueDate !== null && task.dueDate <= limit;
}

function isImportant(task: Task): boolean {
  return task.priority >= 2;
}

interface TaskMatrixProps {
  tasks: ReadonlyArray<Task>;
  projectOf?: (task: Task) => { title: string; color: string } | null;
  onOpen: (task: Task) => void;
}

/** Матрица Эйзенхауэра: 2×2 по срочности и важности. */
export function TaskMatrix({ tasks, projectOf, onOpen }: TaskMatrixProps) {
  const open = tasks.filter((task) => task.status === 'todo' || task.status === 'doing').sort(sortTasks);
  const limit = toLocalDate(addDays(new Date(), 7));

  const quadrants: Array<{ key: string; title: string; hint: string; accent: string; items: Task[] }> = [
    { key: 'today', title: ru.tasks.matrixUrgentImportant, hint: ru.tasks.matrixUrgentImportantHint, accent: 'border-t-red-500', items: open.filter((task) => isUrgent(task, limit) && isImportant(task)) },
    { key: 'upcoming', title: ru.tasks.matrixImportant, hint: ru.tasks.matrixImportantHint, accent: 'border-t-amber-500', items: open.filter((task) => !isUrgent(task, limit) && isImportant(task)) },
    { key: 'delegate', title: ru.tasks.matrixUrgent, hint: ru.tasks.matrixUrgentHint, accent: 'border-t-sky-500', items: open.filter((task) => isUrgent(task, limit) && !isImportant(task)) },
    { key: 'drop', title: ru.tasks.matrixNeither, hint: ru.tasks.matrixNeitherHint, accent: 'border-t-slate-400', items: open.filter((task) => !isUrgent(task, limit) && !isImportant(task)) },
  ];

  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">{ru.tasks.matrixHint}</p>
      {open.length === 0 ? (
        <EmptyState title={ru.tasks.emptyTitle} hint={ru.tasks.emptyHint} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {quadrants.map((quadrant) => (
            <section
              key={quadrant.key}
              aria-label={quadrant.title}
              className={cn('rounded-xl border border-border border-t-2 bg-surface/60', quadrant.accent)}
            >
              <header className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pt-3">
                <h2 className="text-sm font-semibold">{quadrant.title}</h2>
                <span className="text-xs text-muted-foreground">{quadrant.hint}</span>
              </header>
              <div className="p-2">
                {quadrant.items.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-muted-foreground">{ru.tasks.columnEmpty}</p>
                ) : (
                  quadrant.items.map((task) => <TaskRow key={task.id} task={task} project={projectOf?.(task)} onOpen={onOpen} />)
                )}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
