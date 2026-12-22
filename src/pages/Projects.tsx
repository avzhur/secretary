import { Archive, FolderKanban, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Project } from '@shared/types';
import { BackLink } from '@/components/layout/BackLink';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProjectCard } from '@/components/projects/ProjectCard';
import { ProjectDialog } from '@/components/projects/ProjectDialog';
import { EmptyState, ErrorState, Spinner, Button } from '@/components/ui/primitives';
import type { ProjectWithStats } from '@/lib/endpoints';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/notify';
import { useProjects, useReorderProjects } from '@/lib/queries';
import { ru } from '@/i18n/ru';

/** Все проекты карточками; архив — отдельным списком по переключателю. Порядок меняется перетаскиванием. */
export function ProjectsPage() {
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const projects = useProjects(archived);
  const reorder = useReorderProjects();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const [dialog, setDialog] = useState<{ open: boolean; project: Project | null }>({ open: false, project: null });

  // Сразу после перетаскивания показываем новый порядок, не дожидаясь сервера
  const [shownFor, setShownFor] = useState(projects.data);
  const [display, setDisplay] = useState<ProjectWithStats[] | null>(null);
  if (shownFor !== projects.data) {
    setShownFor(projects.data);
    setDisplay(null);
  }
  const list = (display ?? projects.data ?? []).filter((project) => (project.status === 'archived') === archived);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const fromIndex = list.findIndex((project) => project.id === active.id);
    const toIndex = list.findIndex((project) => project.id === over.id);
    if (fromIndex < 0 || toIndex < 0) return;
    const next = arrayMove(list, fromIndex, toIndex);
    setDisplay(next);
    reorder.mutate(
      next.map((project) => project.id),
      { onError: () => setDisplay(null) },
    );
  };

  return (
    <>
      <BackLink />
      <PageHeader
        title={ru.projects.title}
        subtitle={ru.projects.subtitle}
        actions={
          <>
            <Button variant="ghost" onClick={() => setArchived(!archived)} aria-pressed={archived}>
              <Archive size={16} />
              {archived ? ru.projects.hideArchive : ru.projects.showArchive}
            </Button>
            <Button onClick={() => setDialog({ open: true, project: null })}>
              <Plus size={16} />
              {ru.projects.newProject}
            </Button>
          </>
        }
      />

      {projects.isPending ? (
        <Spinner className="m-8" />
      ) : projects.isError ? (
        <ErrorState message={ru.common.loadingError} detail={errorMessage(projects.error)} onRetry={() => void projects.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<FolderKanban />}
          title={archived ? ru.projects.emptyArchive : ru.projects.emptyTitle}
          hint={archived ? undefined : ru.projects.emptyHint}
        />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={list.map((project) => project.id)} strategy={rectSortingStrategy}>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((project) => (
                <SortableProject key={project.id} project={project} onOpen={(opened) => void navigate(`/projects/${opened.id}`)} />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      <ProjectDialog
        key={dialog.open ? 'new' : 'closed'}
        open={dialog.open}
        onOpenChange={(open) => setDialog({ open, project: null })}
        project={dialog.project}
      />
    </>
  );
}

function SortableProject({
  project,
  onOpen,
}: {
  project: ProjectWithStats;
  onOpen: (project: ProjectWithStats) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: project.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      className={cn('flex cursor-grab rounded-xl active:cursor-grabbing', isDragging && 'relative z-10 opacity-60')}
    >
      <ProjectCard project={project} onOpen={onOpen} />
    </div>
  );
}
