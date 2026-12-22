import { useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { Archive, ChevronRight, MoreHorizontal, Pencil, Plus, RotateCcw, StickyNote, Trash2 } from 'lucide-react';
import { PROJECT_COLOR_HEX, PROJECT_STATUSES } from '@shared/constants';
import type { EventItem, Task } from '@shared/types';
import { BackLink } from '@/components/layout/BackLink';
import { PageHeader } from '@/components/layout/PageHeader';
import { EventRow } from '@/components/events/EventRow';
import { EventDialog } from '@/components/events/EventDialog';
import { NoteCard } from '@/components/notes/NoteCard';
import { ProgressBar, ProjectHeading } from '@/components/projects/ProjectBits';
import { ProjectDialog } from '@/components/projects/ProjectDialog';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { TaskFlatList, TaskGroupList } from '@/components/tasks/TaskGroupList';
import { TaskKanban } from '@/components/tasks/TaskKanban';
import { Segmented } from '@/components/ui/tabs';
import {
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  MenuItems,
} from '@/components/ui/overlays';
import { Button, EmptyState, ErrorState, Spinner } from '@/components/ui/primitives';
import { deadlineText, progressText, projectProgress } from '@/lib/projects';
import { eventColor, byStart } from '@/lib/events';
import { errorMessage } from '@/lib/notify';
import { backState } from '@/lib/navigation';
import { useCreateNote, useDeleteProject, useProject, useProjectLookup, useUpdateProject } from '@/lib/queries';
import { ru, formatTemplate } from '@/i18n/ru';
import { cn } from '@/lib/cn';

type Tab = 'board' | 'tasks' | 'meetings' | 'notes';
const TAB_KEYS: ReadonlyArray<Tab> = ['board', 'tasks', 'meetings', 'notes'];

/** Страница проекта: шапка с прогрессом и вкладки — доска, задачи, встречи, заметки. */
export function ProjectPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const query = useProject(id);
  const lookup = useProjectLookup();
  const update = useUpdateProject();
  const remove = useDeleteProject();
  const addNote = useCreateNote();

  // Вкладка хранится в адресе: по ней же возвращаемся из заметки и других разделов
  const tabParam = params.get('tab');
  const tab: Tab = TAB_KEYS.includes(tabParam as Tab) ? (tabParam as Tab) : 'board';
  const setTab = (next: Tab) => {
    const nextParams = new URLSearchParams(params);
    if (next === 'board') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setParams(nextParams, { replace: true, state: location.state });
  };
  const [showDone, setShowDone] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [taskDialog, setTaskDialog] = useState<{ open: boolean; task: Task | null }>({ open: false, task: null });
  const [eventDialog, setEventDialog] = useState<{ open: boolean; event: EventItem | null }>({ open: false, event: null });
  const projectUrl = `/projects/${id}${params.toString() ? `?${params.toString()}` : ''}`;

  if (query.isPending) return <Spinner className="m-8" />;
  if (query.isError || !query.data) {
    return <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} className="m-8" />;
  }

  const { project, stats, tasks, events, notes } = query.data;
  const archived = project.status === 'archived';
  const color = PROJECT_COLOR_HEX[project.color] ?? PROJECT_COLOR_HEX.indigo;
  const activeTasks = tasks.filter((task) => task.status === 'todo' || task.status === 'doing');
  const doneTasks = tasks.filter((task) => task.status === 'done');
  const projectOf = () => ({ title: project.title, color: project.color });
  const projectBack = backState(projectUrl, formatTemplate(ru.projects.backToProject, { title: project.title }));

  const tabs: ReadonlyArray<{ value: Tab; label: string; count: number }> = [
    { value: 'board', label: ru.projects.tabBoard, count: activeTasks.length },
    { value: 'tasks', label: ru.projects.tasks, count: tasks.length },
    { value: 'meetings', label: ru.nav.meetings, count: events.upcoming.length + events.past.length },
    { value: 'notes', label: ru.nav.notes, count: notes.length },
  ];

  const createNoteHere = () => {
    addNote.mutate({ title: '', body: '', projectId: project.id }, { onSuccess: (note) => void navigate(`/notes/${note.id}`, { state: projectBack }) });
  };
  const openNoteHere = (noteId: string) => void navigate(`/notes/${noteId}`, { state: projectBack });

  return (
    <>
      <BackLink defaultTo="/projects" defaultLabel={ru.projects.title} />
      <PageHeader
        title={<ProjectHeading project={project} />}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => update.mutate({ id: project.id, patch: { status: archived ? 'active' : 'archived' } })}
            >
              {archived ? <RotateCcw size={16} /> : <Archive size={16} />}
              {archived ? ru.projects.unarchive : ru.projects.archive}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={ru.common.more}>
                  <MoreHorizontal size={18} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <MenuItems
                  items={[
                    { label: ru.projects.edit, icon: <Pencil size={14} />, onSelect: () => setEditOpen(true) },
                    {
                      label: ru.common.delete,
                      icon: <Trash2 size={14} />,
                      danger: true,
                      onSelect: () => setConfirmDelete(true),
                    },
                  ]}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <div className="mb-6 grid gap-4 rounded-xl border border-border bg-surface/60 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div>
          <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>{progressText(stats)}</span>
            <span>
              {ru.projects.deadline}: {deadlineText(project.deadline)}
            </span>
          </div>
          <ProgressBar value={projectProgress(stats)} color={color} className="mt-1.5" />
        </div>
        <Segmented
          ariaLabel={ru.projects.status}
          value={project.status}
          onChange={(status) => update.mutate({ id: project.id, patch: { status } })}
          options={PROJECT_STATUSES.map((option) => ({ value: option.value, label: option.label }))}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-border pb-3">
        {tabs.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setTab(item.value)}
            aria-current={tab === item.value ? 'page' : undefined}
            className={cn(
              '-mb-3.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === item.value ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
            <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-xs font-normal tabular-nums text-muted-foreground">
              {item.count}
            </span>
          </button>
        ))}
      </div>

      {tab === 'board' && (
        <div className="space-y-3">
          <Button variant="outline" size="sm" onClick={() => setTaskDialog({ open: true, task: null })}>
            <Plus size={15} />
            {ru.projects.newTask}
          </Button>
          {activeTasks.length === 0 ? (
            <EmptyState title={ru.projects.noTasks} />
          ) : (
            <TaskKanban tasks={tasks} projectOf={projectOf} onOpen={(task) => setTaskDialog({ open: true, task })} />
          )}
        </div>
      )}

      {tab === 'tasks' && (
        <div className="space-y-4">
          <Button variant="outline" size="sm" onClick={() => setTaskDialog({ open: true, task: null })}>
            <Plus size={15} />
            {ru.projects.newTask}
          </Button>
          {activeTasks.length === 0 && doneTasks.length === 0 ? (
            <EmptyState title={ru.projects.noTasks} />
          ) : (
            <>
              <TaskGroupList tasks={activeTasks} projectOf={projectOf} onOpen={(task) => setTaskDialog({ open: true, task })} emptyTitle={ru.projects.noTasks} />
              {doneTasks.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowDone(!showDone)}
                    aria-expanded={showDone}
                    className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronRight size={16} className={cn('transition-transform', showDone && 'rotate-90')} />
                    {ru.projects.completedTasks} ({doneTasks.length})
                  </button>
                  {showDone && (
                    <div className="mt-2 opacity-80">
                      <TaskFlatList tasks={doneTasks} projectOf={projectOf} onOpen={(task) => setTaskDialog({ open: true, task })} />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'meetings' && (
        <div className="space-y-5">
          <Button variant="outline" size="sm" onClick={() => setEventDialog({ open: true, event: null })}>
            <Plus size={15} />
            {ru.projects.newMeeting}
          </Button>
          {events.upcoming.length === 0 && events.past.length === 0 ? (
            <EmptyState title={ru.projects.noEvents} />
          ) : (
            <>
              {events.upcoming.length > 0 && (
                <section aria-label={ru.meetings.upcoming}>
                  <h2 className="mb-1 text-sm font-semibold text-muted-foreground">{ru.meetings.upcoming}</h2>
                  {[...events.upcoming].sort(byStart).map((event) => (
                    <EventRow key={event.recurrenceId ?? event.id} event={event} color={eventColor(event, lookup)} onOpen={(opened) => setEventDialog({ open: true, event: opened })} />
                  ))}
                </section>
              )}
              {events.past.length > 0 && (
                <section aria-label={ru.meetings.past}>
                  <h2 className="mb-1 text-sm font-semibold text-muted-foreground">{ru.meetings.past}</h2>
                  {[...events.past].sort((a, b) => byStart(b, a)).map((event) => (
                    <EventRow key={event.recurrenceId ?? event.id} event={event} color={eventColor(event, lookup)} onOpen={(opened) => setEventDialog({ open: true, event: opened })} />
                  ))}
                </section>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'notes' && (
        <div className="space-y-4">
          <Button variant="outline" size="sm" onClick={createNoteHere} disabled={addNote.isPending}>
            <Plus size={15} />
            {ru.notes.newNote}
          </Button>
          {notes.length === 0 ? (
            <EmptyState icon={<StickyNote />} title={ru.projects.noNotes} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {notes.map((note) => (
                <NoteCard key={note.id} note={note} project={projectOf()} onOpen={(opened) => openNoteHere(opened.id)} />
              ))}
            </div>
          )}
        </div>
      )}

      <ProjectDialog
        key={editOpen ? 'edit' : 'closed'}
        open={editOpen}
        onOpenChange={setEditOpen}
        project={project}
      />
      <TaskDialog
        open={taskDialog.open}
        onOpenChange={(open) => setTaskDialog({ open, task: null })}
        task={taskDialog.task}
        defaults={{ projectId: project.id }}
      />
      <EventDialog
        open={eventDialog.open}
        onOpenChange={(open) => setEventDialog({ open, event: null })}
        event={eventDialog.event}
        defaults={{ projectId: project.id }}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={ru.projects.deleteConfirm}
        confirmLabel={ru.common.delete}
        danger
        pending={remove.isPending}
        onConfirm={() =>
          remove.mutate(project.id, {
            onSuccess: () => {
              setConfirmDelete(false);
              void navigate('/projects');
            },
          })
        }
      />
    </>
  );
}
