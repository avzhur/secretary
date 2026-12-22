import { Archive, GripVertical } from 'lucide-react';
import { PROJECT_COLOR_HEX } from '@shared/constants';
import type { ProjectWithStats } from '@/lib/endpoints';
import { daysUntil } from '@/lib/dates';
import { deadlineLabel, progressText, projectProgress } from '@/lib/projects';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { ProgressBar } from './ProjectBits';

interface ProjectCardProps {
  project: ProjectWithStats;
  onOpen: (project: ProjectWithStats) => void;
}

/** Карточка проекта в общем списке: цвет, описание, прогресс и дедлайн. */
export function ProjectCard({ project, onOpen }: ProjectCardProps) {
  const color = PROJECT_COLOR_HEX[project.color] ?? PROJECT_COLOR_HEX.indigo;
  const overdue = project.deadline !== null && daysUntil(project.deadline) < 0;

  return (
    <button
      type="button"
      onClick={() => onOpen(project)}
      className="group flex flex-1 flex-col rounded-xl border border-border bg-surface/60 p-4 text-left transition-colors hover:border-ring/50 hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <span className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-base font-semibold transition-colors group-hover:text-primary">{project.title}</span>
            {project.status === 'archived' && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                <Archive size={11} />
                {ru.projects.archived}
              </span>
            )}
          </span>
          {project.description && (
            <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">{project.description}</span>
          )}
        </span>
        <GripVertical
          size={14}
          aria-hidden="true"
          className="mt-1 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-muted-foreground"
        />
      </span>
      <span className="mt-auto block pt-4">
        <span className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>{progressText(project.stats)}</span>
          <span className={cn('truncate', overdue && 'font-medium text-destructive')}>
            {deadlineLabel(project.deadline) ?? ru.projects.noDeadline}
          </span>
        </span>
        <ProgressBar value={projectProgress(project.stats)} color={color} className="mt-1.5" />
      </span>
    </button>
  );
}
