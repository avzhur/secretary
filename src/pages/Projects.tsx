import { Archive, FolderKanban, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Project } from '@shared/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProjectCard } from '@/components/projects/ProjectCard';
import { ProjectDialog } from '@/components/projects/ProjectDialog';
import { EmptyState, ErrorState, Spinner, Button } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/notify';
import { useProjects } from '@/lib/queries';
import { ru } from '@/i18n/ru';

/** Все проекты карточками; архив — отдельным списком по переключателю. */
export function ProjectsPage() {
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const projects = useProjects(archived);
  const [dialog, setDialog] = useState<{ open: boolean; project: Project | null }>({ open: false, project: null });

  const list = (projects.data ?? []).filter((project) => (project.status === 'archived') === archived);

  return (
    <>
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
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((project) => (
            <ProjectCard key={project.id} project={project} onOpen={(opened) => void navigate(`/projects/${opened.id}`)} />
          ))}
        </div>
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
