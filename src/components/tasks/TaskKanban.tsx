import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Task, TaskStatus } from '@shared/types';
import { KANBAN_COLUMNS } from '@/lib/taskGroups';
import { useBatchTasks, useReorderTasks } from '@/lib/queries';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { TaskRow } from './TaskRow';

type ProjectLookup = (task: Task) => { title: string; color: string } | null;

interface TaskKanbanProps {
  tasks: ReadonlyArray<Task>;
  projectOf?: ProjectLookup;
  onOpen: (task: Task) => void;
}

/** Доска «К выполнению / В работе / Готово»: задачи перетаскиваются между колонками и по порядку. */
export function TaskKanban({ tasks, projectOf, onOpen }: TaskKanbanProps) {
  const reorder = useReorderTasks();
  const batch = useBatchTasks();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Сразу после перетаскивания показываем новый порядок, не дожидаясь сервера
  const [shownFor, setShownFor] = useState(tasks);
  const [display, setDisplay] = useState<ReadonlyArray<Task> | null>(null);
  if (shownFor !== tasks) {
    setShownFor(tasks);
    setDisplay(null);
  }
  const visible = display ?? tasks;

  const onDragEnd = ({ active: dragged, over }: DragEndEvent) => {
    if (!over) return;
    const moving = tasks.find((task) => task.id === dragged.id);
    const overTask = tasks.find((task) => task.id === over.id);
    const target = overTask?.status ?? KANBAN_COLUMNS.find((column) => column.status === String(over.id))?.status;
    if (!moving || !target) return;

    const source = tasks.filter((task) => task.status === moving.status);
    const destination = tasks.filter((task) => task.status === target);
    const fromIndex = source.findIndex((task) => task.id === moving.id);
    // На задачу — встать на её место, на пустое место колонки — в конец
    const toIndex = overTask ? destination.findIndex((task) => task.id === overTask.id) : destination.length;

    let nextSource: Task[];
    let nextTarget: Task[];
    if (target === moving.status) {
      nextTarget = arrayMove(source, fromIndex, toIndex);
      nextSource = nextTarget;
    } else {
      nextSource = source.filter((task) => task.id !== moving.id);
      nextTarget = destination.filter((task) => task.id !== moving.id);
      nextTarget.splice(toIndex, 0, moving);
    }

    const rest = tasks.filter((task) => task.status !== moving.status && task.status !== target);
    const moved = nextTarget.map((task) => (task.status === target ? task : { ...task, status: target }));
    setDisplay([...rest, ...nextSource, ...moved]);

    // Перенос в «Готово» и обратно — это завершение и возврат в работу: нужны отметки времени
    if (target !== moving.status && (target === 'done' || moving.status === 'done')) {
      batch.mutate([[moving.id], target === 'done' ? 'complete' : 'uncomplete']);
      return;
    }
    reorder.mutate([
      { status: moving.status, ids: nextSource.map((task) => task.id) },
      { status: target, ids: nextTarget.map((task) => task.id) },
    ]);
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
      <div className="grid min-w-[720px] grid-cols-3 gap-3 overflow-x-auto pb-2">
        {KANBAN_COLUMNS.map((column) => {
          const items = visible.filter((task) => task.status === column.status);
          return (
            <Column key={column.status} status={column.status} label={column.label} count={items.length}>
              <SortableContext items={items.map((task) => task.id)} strategy={verticalListSortingStrategy}>
                {items.map((task) => (
                  <SortableCard key={task.id} task={task} projectOf={projectOf} onOpen={onOpen} />
                ))}
              </SortableContext>
            </Column>
          );
        })}
      </div>
    </DndContext>
  );
}

function Column({ status, label, count, children }: { status: TaskStatus; label: string; count: number; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section aria-label={label} className="flex min-h-64 flex-col rounded-xl border border-border bg-surface/60">
      <header className="flex items-center justify-between px-3 py-2.5">
        <h2 className="text-sm font-semibold">{label}</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{count}</span>
      </header>
      <div ref={setNodeRef} className={cn('flex flex-1 flex-col gap-1 p-2 transition-colors', isOver && 'bg-accent/40')}>
        {count === 0 && (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
            {ru.tasks.columnEmpty}
          </p>
        )}
        {children}
      </div>
    </section>
  );
}

function SortableCard({ task, projectOf, onOpen }: { task: Task; projectOf?: ProjectLookup; onOpen: (task: Task) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      className={cn('cursor-grab rounded-lg bg-background shadow-sm active:cursor-grabbing', isDragging && 'opacity-40')}
    >
      <TaskRow task={task} project={projectOf?.(task)} onOpen={onOpen} />
    </div>
  );
}
