import { PROJECT_COLOR_HEX } from '@shared/constants';
import type { Project } from '@shared/types';
import { cn } from '@/lib/cn';

export function ProgressBar({ value, color, className }: { value: number; color: string; className?: string }) {
  const percent = Math.round(value * 100);
  return (
    <div
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('h-1.5 overflow-hidden rounded-full bg-muted', className)}
    >
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${percent}%`, backgroundColor: color }} />
    </div>
  );
}

export function ProjectDot({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: PROJECT_COLOR_HEX[color] ?? PROJECT_COLOR_HEX.indigo }}
    />
  );
}

/** Шапка проекта: цветная метка, название и описание. */
export function ProjectHeading({ project }: { project: Project }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-3">
        <ProjectDot color={project.color} />
        <h1 className="truncate text-2xl font-semibold tracking-tight">{project.title}</h1>
      </div>
      {project.description && <p className="mt-1 text-sm text-muted-foreground">{project.description}</p>}
    </div>
  );
}
