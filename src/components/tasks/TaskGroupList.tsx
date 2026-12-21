import { Inbox } from 'lucide-react';
import { toLocalDate } from '@shared/recurrence';
import type { Task } from '@shared/types';
import { EmptyState } from '@/components/ui/primitives';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { groupTasks, type TaskGroupKey, type TaskGroup } from '@/lib/taskGroups';
import { TaskRow } from './TaskRow';

export type { TaskGroup, TaskGroupKey };

const GROUP_CLASS: Record<TaskGroupKey, string> = {
  overdue: 'text-destructive',
  today: 'text-foreground',
  upcoming: 'text-muted-foreground',
  inbox: 'text-muted-foreground',
  someday: 'text-muted-foreground',
};

interface TaskGroupListProps {
  tasks: ReadonlyArray<Task>;
  /** Показывать только эти группы (например, только входящие) */
  only?: ReadonlyArray<TaskGroupKey>;
  projectOf?: (task: Task) => { title: string; color: string } | null;
  onOpen: (task: Task) => void;
  selectable?: boolean;
  selected?: ReadonlySet<string>;
  onSelect?: (task: Task, selected: boolean) => void;
  emptyTitle?: string;
  emptyHint?: string;
}

/** Список задач по группам. */
export function TaskGroupList({ tasks, only, projectOf, onOpen, selectable, selected, onSelect, emptyTitle, emptyHint }: TaskGroupListProps) {
  if (tasks.length === 0) {
    return <EmptyState title={emptyTitle ?? ru.tasks.emptyTitle} hint={emptyHint ?? ru.tasks.emptyHint} className="mt-2" />;
  }
  const todayDate = toLocalDate(new Date());
  const groups = groupTasks(tasks, todayDate).filter((group) => !only || only.includes(group.key));

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.key} aria-label={group.title}>
          <h2 className={cn('mb-1 flex items-center gap-2 px-2 text-sm font-semibold', GROUP_CLASS[group.key])}>
            {group.key === 'inbox' && <Inbox size={14} />}
            {group.title}
            <span className="font-normal text-muted-foreground">{group.tasks.length}</span>
          </h2>
          <div>
            {group.tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                project={projectOf?.(task) ?? null}
                onOpen={onOpen}
                selectable={selectable}
                selected={selected?.has(task.id) ?? false}
                onSelect={onSelect}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

interface TaskFlatListProps {
  tasks: ReadonlyArray<Task>;
  projectOf?: (task: Task) => { title: string; color: string } | null;
  onOpen: (task: Task) => void;
}

/** Список без групп — в том порядке, в каком его вернул сервер. */
export function TaskFlatList({ tasks, projectOf, onOpen }: TaskFlatListProps) {
  return (
    <div>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} project={projectOf?.(task)} onOpen={onOpen} />
      ))}
    </div>
  );
}
