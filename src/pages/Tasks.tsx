import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { ChevronRight, Columns3, LayoutGrid, List, ListChecks, Plus } from 'lucide-react';
import type { Task } from '@shared/types';
import { BackLink } from '@/components/layout/BackLink';
import { PageHeader } from '@/components/layout/PageHeader';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { TaskFlatList, TaskGroupList } from '@/components/tasks/TaskGroupList';
import { TaskKanban } from '@/components/tasks/TaskKanban';
import { TaskMatrix } from '@/components/tasks/TaskMatrix';
import { SimpleSelect } from '@/components/ui/forms';
import { ConfirmDialog } from '@/components/ui/overlays';
import { Button, ErrorState, Input, Spinner } from '@/components/ui/primitives';
import { Segmented } from '@/components/ui/tabs';
import type { TaskFilter } from '@/lib/endpoints';
import { errorMessage } from '@/lib/notify';
import { useBatchTasks, useCreateTask, useProjects, useTags, useTask, useTasks } from '@/lib/queries';
import { ru, formatTemplate } from '@/i18n/ru';
import { cn } from '@/lib/cn';

type View = 'list' | 'matrix' | 'kanban';
type Scope = 'active' | 'done' | 'inbox';

const ANY = '__all';

const VIEWS: ReadonlyArray<{ value: View; label: string; icon: typeof List }> = [
  { value: 'list', label: ru.tasks.tabList, icon: List },
  { value: 'matrix', label: ru.tasks.tabMatrix, icon: LayoutGrid },
  { value: 'kanban', label: ru.tasks.tabKanban, icon: Columns3 },
];

const SCOPES: ReadonlyArray<{ value: Scope; label: string }> = [
  { value: 'active', label: ru.tasks.scopeActive },
  { value: 'inbox', label: ru.tasks.scopeInbox },
  { value: 'done', label: ru.tasks.scopeDone },
];

function oneOf<T extends string>(value: string | null, allowed: ReadonlyArray<T>, fallback: T): T {
  return allowed.find((option) => option === value) ?? fallback;
}

export function TasksPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const view = oneOf(params.get('view'), ['list', 'matrix', 'kanban'] as const, 'list');
  const scope = oneOf(params.get('scope'), ['active', 'inbox', 'done'] as const, 'active');
  const projectId = params.get('project') ?? '';
  const tag = params.get('tag') ?? '';

  const setParam = (key: string, value: string, defaultValue: string) => {
    const next = new URLSearchParams(params);
    if (value === defaultValue) next.delete(key);
    else next.set(key, value);
    // Состояние возврата сохраняется при смене фильтров
    setParams(next, { replace: true, state: location.state });
  };

  const filter: TaskFilter = {
    projectId: projectId || undefined,
    tag: tag || undefined,
    inbox: scope === 'inbox' ? true : undefined,
    status: scope === 'done' ? ['done'] : undefined,
  };
  const tasks = useTasks(filter);
  const projects = useProjects();
  const tags = useTags();
  const create = useCreateTask();
  const batch = useBatchTasks();

  const [title, setTitle] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const completed = useTasks({ projectId: filter.projectId, tag: filter.tag, status: ['done'] }, showCompleted && scope === 'active');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [dialog, setDialog] = useState<{ open: boolean; task: Task | null }>({ open: false, task: null });
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Быстрый переход из палитры, быстрого добавления и уведомлений: ?new=1 и ?open=<id>
  const openId = params.get('open') ?? '';
  const opened = useTask(openId || undefined);
  const newFromUrl = params.get('new') === '1';
  const dialogOpen = dialog.open || newFromUrl || Boolean(openId && opened.data?.task);
  const dialogTask = dialog.task ?? (newFromUrl ? null : (opened.data?.task ?? null));
  const clearDialogParams = () => {
    if (!params.has('new') && !params.has('open')) return;
    const next = new URLSearchParams(params);
    next.delete('new');
    next.delete('open');
    setParams(next, { replace: true, state: location.state });
  };
  const onDialogChange = (open: boolean) => {
    if (open) {
      setDialog({ open: true, task: null });
      return;
    }
    setDialog({ open: false, task: null });
    clearDialogParams();
  };
  useEffect(() => {
    if (openId && opened.isError) clearDialogParams();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- сбрасываем только устаревший ?open
  }, [openId, opened.isError]);

  const projectOf = (task: Task) => {
    const project = projects.data?.find((item) => item.id === task.projectId);
    return project ? { title: project.title, color: project.color } : null;
  };

  const openTask = (task: Task) => setDialog({ open: true, task });

  const addTask = (event: FormEvent) => {
    event.preventDefault();
    const name = title.trim();
    if (name === '') return;
    setTitle('');
    create.mutate(
      { title: name, projectId: projectId || null },
      { onError: () => setTitle(name) },
    );
  };

  const toggleSelect = (task: Task, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(task.id);
    else next.delete(task.id);
    setSelected(next);
  };

  const completeSelected = () => {
    batch.mutate([Array.from(selected), 'complete'], { onSuccess: () => setSelected(new Set()) });
  };

  const deleteSelected = () => {
    batch.mutate([Array.from(selected), 'delete'], {
      onSuccess: () => {
        setSelected(new Set());
        setConfirmDelete(false);
        setSelecting(false);
      },
    });
  };

  const rowProps = {
    projectOf,
    onOpen: openTask,
    selectable: selecting,
    selected,
    onSelect: toggleSelect,
  } as const;

  return (
    <>
      <BackLink />
      <PageHeader
        title={ru.tasks.title}
        actions={
          <Segmented
            ariaLabel={ru.tasks.title}
            value={view}
            onChange={(next) => setParam('view', next, 'list')}
            options={VIEWS}
          />
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          ariaLabel={ru.tasks.scopeActive}
          value={scope}
          onChange={(next) => setParam('scope', next, 'active')}
          options={SCOPES}
        />
        <SimpleSelect
          aria-label={ru.tasks.project}
          value={projectId || ANY}
          onValueChange={(value) => setParam('project', value === ANY ? '' : value, '')}
          options={[
            { value: ANY, label: ru.tasks.anyProject },
            ...(projects.data ?? []).map((project) => ({ value: project.id, label: project.title })),
          ]}
          className="w-48"
        />
        <SimpleSelect
          aria-label={ru.tasks.tags}
          value={tag || ANY}
          onValueChange={(value) => setParam('tag', value === ANY ? '' : value, '')}
          options={[
            { value: ANY, label: ru.tasks.anyTag },
            ...(tags.data ?? []).map((item) => ({ value: item.name, label: `#${item.name}` })),
          ]}
          className="w-44"
        />
        <div className="flex-1" />
        {view === 'list' && scope !== 'done' && tasks.data && tasks.data.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelecting(!selecting);
              setSelected(new Set());
            }}
          >
            <ListChecks size={15} />
            {selecting ? ru.tasks.cancelSelection : ru.tasks.select}
          </Button>
        )}
        <Button onClick={() => setDialog({ open: true, task: null })}>
          <Plus size={16} />
          {ru.tasks.newTask}
        </Button>
      </div>

      {selected.size > 0 && (
        <div className="sticky top-0 z-10 mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 shadow-sm">
          <span className="mr-2 text-sm font-medium">
            {formatTemplate(ru.tasks.selectedCount, { count: selected.size })}
          </span>
          <Button size="sm" onClick={completeSelected}>
            {ru.tasks.completeSelected}
          </Button>
          <Button size="sm" variant="outline" className="text-destructive" onClick={() => setConfirmDelete(true)}>
            {ru.tasks.deleteSelected}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSelected(new Set());
              setSelecting(false);
            }}
          >
            {ru.tasks.cancelSelection}
          </Button>
        </div>
      )}

      {tasks.isPending ? (
        <Spinner className="m-8" />
      ) : tasks.isError ? (
        <ErrorState message={ru.common.loadingError} detail={errorMessage(tasks.error)} onRetry={() => void tasks.refetch()} />
      ) : (
        <>
          {view === 'list' && (
            <>
              {scope === 'active' && (
                <form onSubmit={addTask} className="mb-4 flex items-center gap-2 rounded-lg border border-transparent px-2 focus-within:border-border focus-within:bg-surface">
                  <Plus size={16} className="shrink-0 text-muted-foreground" />
                  <Input
                    aria-label={ru.tasks.addPlaceholder}
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder={ru.tasks.addPlaceholder}
                    className="h-9 border-transparent bg-transparent focus:border-transparent focus:ring-0"
                  />
                </form>
              )}
              {scope === 'done' ? (
                tasks.data.length === 0 ? (
                  <TaskGroupList tasks={[]} projectOf={projectOf} onOpen={openTask} emptyTitle={ru.tasks.emptyTitle} emptyHint={ru.tasks.emptyFiltered} />
                ) : (
                  <TaskFlatList tasks={tasks.data} projectOf={projectOf} onOpen={openTask} />
                )
              ) : (
                <>
                  <TaskGroupList
                    tasks={tasks.data}
                    only={scope === 'inbox' ? ['inbox'] : undefined}
                    emptyHint={scope === 'inbox' || projectId || tag ? ru.tasks.emptyFiltered : undefined}
                    {...rowProps}
                  />
                  {scope === 'active' && (
                    <div className="mt-8">
                      <button
                        type="button"
                        onClick={() => setShowCompleted(!showCompleted)}
                        aria-expanded={showCompleted}
                        className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ChevronRight size={16} className={cn('transition-transform', showCompleted && 'rotate-90')} />
                        {showCompleted ? ru.tasks.hideCompleted : ru.tasks.showCompleted}
                      </button>
                      {showCompleted &&
                        (completed.isPending ? (
                          <Spinner className="m-4" />
                        ) : (
                          <div className="mt-2 opacity-80">
                            <TaskFlatList tasks={completed.data ?? []} projectOf={projectOf} onOpen={openTask} />
                          </div>
                        ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {view === 'matrix' && <TaskMatrix tasks={tasks.data} projectOf={projectOf} onOpen={openTask} />}
          {view === 'kanban' && <TaskKanban tasks={tasks.data} projectOf={projectOf} onOpen={openTask} />}
        </>
      )}

      <TaskDialog
        open={dialogOpen}
        onOpenChange={onDialogChange}
        task={dialogTask}
        defaults={{ projectId: projectId || null }}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={ru.tasks.deleteSelectedConfirm}
        confirmLabel={ru.common.delete}
        danger
        pending={batch.isPending}
        onConfirm={deleteSelected}
      />
    </>
  );
}
