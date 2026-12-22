import { useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import { DEFAULT_PROJECT_COLOR, PROJECT_COLORS, PROJECT_STATUSES } from '@shared/constants';
import type { ProjectCreateInput } from '@shared/schemas';
import type { Project, ProjectStatus } from '@shared/types';
import { DateField } from '@/components/ui/dateTime';
import { SimpleSelect } from '@/components/ui/forms';
import { Dialog } from '@/components/ui/overlays';
import { Button, Field, Input, Spinner, Textarea } from '@/components/ui/primitives';
import { ApiError } from '@/lib/api';
import { ru } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { useCreateProject, useUpdateProject } from '@/lib/queries';
import { cn } from '@/lib/cn';

interface ProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Проект для редактирования; без него создаётся новый */
  project?: Project | null;
}

/** Создание и настройки проекта: название, описание, цвет, дедлайн, статус. */
export function ProjectDialog({ open, onOpenChange, project }: ProjectDialogProps) {
  const create = useCreateProject(true);
  const update = useUpdateProject(true);
  const [title, setTitle] = useState(project?.title ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [color, setColor] = useState(project?.color ?? DEFAULT_PROJECT_COLOR);
  const [deadline, setDeadline] = useState(project?.deadline ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? 'active');

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const fieldErrors = error instanceof ApiError ? error.fieldErrors : {};

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() === '') return;
    const input: ProjectCreateInput = {
      title: title.trim(),
      description: description.trim(),
      color,
      deadline: deadline || null,
    };
    if (project) {
      update.mutate({ id: project.id, patch: { ...input, status } }, { onSuccess: () => onOpenChange(false) });
    } else {
      create.mutate(input, {
        onSuccess: () => {
          toast.success(ru.projects.created);
          onOpenChange(false);
        },
      });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
      title={project ? ru.projects.editProject : ru.projects.newProject}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            {ru.common.cancel}
          </Button>
          <Button type="submit" form="project-form" disabled={pending || title.trim() === ''}>
            {pending && <Spinner />}
            {project ? ru.common.save : ru.common.create}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit} className="space-y-4">
        <Field label={ru.projects.name} error={fieldErrors.title}>
          <Input
            autoFocus
            aria-label={ru.projects.name}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={ru.projects.titlePlaceholder}
            maxLength={200}
          />
        </Field>
        <Field label={ru.events.description} error={fieldErrors.description}>
          <Textarea
            aria-label={ru.events.description}
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={ru.projects.descriptionPlaceholder}
          />
        </Field>
        <Field label={ru.projects.color}>
          <div role="radiogroup" aria-label={ru.projects.color} className="flex flex-wrap gap-2 pt-1">
            {PROJECT_COLORS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={color === option.value}
                aria-label={option.label}
                title={option.label}
                onClick={() => setColor(option.value)}
                style={{ backgroundColor: option.hex }}
                className={cn(
                  'h-7 w-7 rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  color === option.value && 'scale-110 ring-2 ring-ring ring-offset-2 ring-offset-background',
                )}
              />
            ))}
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={ru.projects.deadline} error={fieldErrors.deadline}>
            <DateField
              ariaLabel={ru.projects.deadline}
              value={deadline}
              onChange={setDeadline}
              placeholder={ru.projects.noDeadline}
            />
          </Field>
          {project && (
            <Field label={ru.projects.status}>
              <SimpleSelect
                aria-label={ru.projects.status}
                value={status}
                onValueChange={(value) => setStatus(value as ProjectStatus)}
                options={PROJECT_STATUSES.map((option) => ({ value: option.value, label: option.label }))}
              />
            </Field>
          )}
        </div>
        {error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(error)}
          </p>
        )}
      </form>
    </Dialog>
  );
}
