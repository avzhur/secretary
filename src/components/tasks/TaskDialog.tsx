import { useState } from 'react';
import type { FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Plus, Repeat, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PRIORITIES, TASK_STATUSES } from '@shared/constants';
import { RECURRENCE_NONE, RECURRENCE_PRESETS, describeRRule, toLocalDate, toLocalTime } from '@shared/recurrence';
import type { TaskCreateInput, TaskUpdateInput } from '@shared/schemas';
import type { Priority, Task, TaskStatus } from '@shared/types';
import { TagInput } from '@/components/common/TagInput';
import { DateField, NumberStepper, TimeField } from '@/components/ui/dateTime';
import { SimpleSelect, Switch } from '@/components/ui/forms';
import { ConfirmDialog, Dialog } from '@/components/ui/overlays';
import { Button, Field, Input, Spinner, Textarea } from '@/components/ui/primitives';
import { Segmented } from '@/components/ui/tabs';
import { ApiError } from '@/lib/api';
import { toMoment } from '@/lib/dates';
import { ru, formatTemplate } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { keys, useCreateTask, useDeleteTask, useProjects, useTags, useTask, useUpdateTask } from '@/lib/queries';
import { cn } from '@/lib/cn';
import { TaskCheckbox } from './TaskBits';

const NO_PROJECT = '__none';

type Scope = 'one' | 'all';

const SCOPE_OPTIONS = [
  { value: 'one', label: ru.tasks.scopeThis },
  { value: 'all', label: ru.tasks.scopeAll },
] as const;

const ACTIVE_STATUSES = TASK_STATUSES.filter((status) => status.value === 'todo' || status.value === 'doing');

const REPEAT_OPTIONS = [
  { value: RECURRENCE_NONE, label: describeRRule(null) },
  ...RECURRENCE_PRESETS.map((preset) => ({ value: preset.value, label: preset.label })),
];

/** Форма задачи в том виде, в каком её редактируют: пустая строка означает «не задано». */
interface TaskDraft {
  title: string;
  description: string;
  projectId: string | null;
  status: TaskStatus;
  priority: Priority;
  dueDate: string;
  dueTime: string;
  /** Тайм-блок: дата, начало и конец (в один день) */
  blockDate: string;
  blockStart: string;
  blockEnd: string;
  estimateMinutes: string;
  rrule: string;
  tags: string[];
  /** undefined — сервер сам решает: задача без проекта и срока попадает во входящие */
  inbox: boolean | undefined;
}

interface TaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Редактируемая задача; без неё создаётся новая */
  task?: Task | null;
  /** Начальные значения для новой задачи */
  defaults?: { projectId?: string | null; dueDate?: string; inbox?: boolean };
}

function emptyDraft(defaults?: TaskDialogProps['defaults']): TaskDraft {
  return {
    title: '',
    description: '',
    projectId: defaults?.projectId ?? null,
    status: 'todo',
    priority: 0,
    dueDate: defaults?.dueDate ?? '',
    dueTime: '',
    blockDate: '',
    blockStart: '',
    blockEnd: '',
    estimateMinutes: '',
    rrule: '',
    tags: [],
    inbox: defaults?.inbox,
  };
}

function draftFromTask(task: Task): TaskDraft {
  const start = task.scheduledStart ? new Date(task.scheduledStart) : null;
  const end = task.scheduledEnd ? new Date(task.scheduledEnd) : null;
  return {
    title: task.title,
    description: task.description,
    projectId: task.projectId,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate ?? '',
    dueTime: task.dueTime ?? '',
    blockDate: start ? toLocalDate(start) : '',
    blockStart: start ? toLocalTime(start) : '',
    blockEnd: end ? toLocalTime(end) : '',
    estimateMinutes: task.estimateMinutes === null ? '' : String(task.estimateMinutes),
    rrule: task.rrule ?? '',
    tags: task.tags.map((tag) => tag.name),
    inbox: task.inbox,
  };
}

/** Тайм-блок в порядке, если он не задан или у него заполнены начало и конец, причём конец позже. */
function validBlock(draft: TaskDraft): boolean {
  if (!draft.blockDate) return true;
  return Boolean(draft.blockStart && draft.blockEnd && draft.blockEnd > draft.blockStart);
}

function blockOf(draft: TaskDraft): Pick<TaskCreateInput, 'scheduledStart' | 'scheduledEnd'> {
  if (!draft.blockDate || !draft.blockStart || !draft.blockEnd) return { scheduledStart: null, scheduledEnd: null };
  return {
    scheduledStart: toMoment(draft.blockDate, draft.blockStart).toISOString(),
    scheduledEnd: toMoment(draft.blockDate, draft.blockEnd).toISOString(),
  };
}

function toInput(draft: TaskDraft): TaskCreateInput {
  return {
    title: draft.title.trim(),
    description: draft.description,
    projectId: draft.projectId,
    status: draft.status,
    priority: draft.priority,
    dueDate: draft.dueDate || null,
    dueTime: draft.dueTime || null,
    ...blockOf(draft),
    estimateMinutes: draft.estimateMinutes === '' ? null : Number(draft.estimateMinutes),
    rrule: draft.rrule || null,
    tags: draft.tags,
    inbox: draft.inbox,
  };
}

/** Во входящих по умолчанию: нет ни проекта, ни срока, ни тайм-блока. */
function isAutoInbox(draft: TaskDraft): boolean {
  return draft.projectId === null && draft.dueDate === '' && draft.blockDate === '';
}

/** Изменённые поля формы → поля для сервера. Незавершённый тайм-блок не отправляется. */
function patchFrom(draft: TaskDraft, changed: Partial<TaskDraft>): TaskUpdateInput {
  const patch: TaskUpdateInput = {};
  if ('projectId' in changed) patch.projectId = draft.projectId;
  if ('status' in changed) patch.status = draft.status;
  if ('priority' in changed) patch.priority = draft.priority;
  if ('dueDate' in changed) patch.dueDate = draft.dueDate || null;
  if ('dueTime' in changed) patch.dueTime = draft.dueTime || null;
  if ('rrule' in changed) patch.rrule = draft.rrule || null;
  if ('estimateMinutes' in changed) patch.estimateMinutes = draft.estimateMinutes === '' ? null : Number(draft.estimateMinutes);
  if ('tags' in changed) patch.tags = draft.tags;
  if ('inbox' in changed && draft.inbox !== undefined) patch.inbox = draft.inbox;
  if ('blockDate' in changed || 'blockStart' in changed || 'blockEnd' in changed) {
    if (!validBlock(draft)) return patch;
    Object.assign(patch, blockOf(draft));
  }
  return patch;
}

/** Ближайший получасовой момент — начало тайм-блока по умолчанию. */
function defaultBlock(): Pick<TaskDraft, 'blockDate' | 'blockStart' | 'blockEnd'> {
  const start = new Date();
  start.setMinutes(start.getMinutes() + (30 - (start.getMinutes() % 30)), 0, 0);
  const end = new Date(start.getTime() + 60 * 60000);
  return { blockDate: toLocalDate(start), blockStart: toLocalTime(start), blockEnd: toLocalTime(end) };
}

interface TaskFieldsProps {
  draft: TaskDraft;
  set: (patch: Partial<TaskDraft>) => void;
  projects: ReadonlyArray<{ id: string; title: string }> | undefined;
  tagNames: ReadonlyArray<string>;
  /** Тайм-блок заполнен неверно — показать ошибку под ним */
  blockInvalid?: boolean;
  /** Показывать переключатель «к выполнению / в работе» */
  showStatus?: boolean;
}

/** Боковая колонка формы: проект, приоритет, срок, повторение, тайм-блок, метки. */
function TaskFields({ draft, set, projects, tagNames, blockInvalid = false, showStatus = false }: TaskFieldsProps) {
  return (
    <div className="space-y-4">
      {showStatus && (
        <Field label={ru.tasks.status}>
          <Segmented
            ariaLabel={ru.tasks.status}
            value={draft.status}
            onChange={(status) => set({ status })}
            options={ACTIVE_STATUSES.map((status) => ({ value: status.value, label: status.label }))}
            className="w-full [&>*]:flex-1"
          />
        </Field>
      )}
      <Field label={ru.tasks.project}>
        <SimpleSelect
          aria-label={ru.tasks.project}
          value={draft.projectId ?? NO_PROJECT}
          onValueChange={(value) => set({ projectId: value === NO_PROJECT ? null : value })}
          options={[
            { value: NO_PROJECT, label: ru.tasks.noProject },
            ...(projects ?? []).map((project) => ({ value: project.id, label: project.title })),
          ]}
        />
      </Field>
      <Field label={ru.tasks.priority}>
        <SimpleSelect
          aria-label={ru.tasks.priority}
          value={String(draft.priority)}
          onValueChange={(value) => set({ priority: Number(value) as Priority })}
          options={PRIORITIES.map((priority) => ({ value: String(priority.value), label: priority.label }))}
        />
      </Field>
      <div className="space-y-1.5">
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
          <Field label={ru.tasks.due}>
            <DateField
              ariaLabel={ru.tasks.due}
              value={draft.dueDate}
              onChange={(dueDate) => set(dueDate === '' ? { dueDate, dueTime: '' } : { dueDate })}
              placeholder={ru.tasks.noDate}
            />
          </Field>
          <Field label={ru.tasks.dueTime}>
            <TimeField
              ariaLabel={ru.tasks.dueTime}
              value={draft.dueTime}
              onChange={(dueTime) => set({ dueTime })}
              disabled={draft.dueDate === ''}
            />
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">{ru.tasks.dueHint}</p>
      </div>
      <Field label={ru.tasks.repeat}>
        <SimpleSelect
          aria-label={ru.tasks.repeat}
          value={draft.rrule || RECURRENCE_NONE}
          onValueChange={(value) => set({ rrule: value === RECURRENCE_NONE ? '' : value })}
          options={REPEAT_OPTIONS}
        />
      </Field>
      <Field label={ru.tasks.estimate}>
        <NumberStepper
          ariaLabel={ru.tasks.estimate}
          value={draft.estimateMinutes}
          onChange={(estimateMinutes) => set({ estimateMinutes })}
          max={1440}
          step={5}
          suffix={ru.common.minutes}
          placeholder="30"
          className="w-36"
        />
      </Field>
      <Field label={ru.tasks.timeBlock} hint={blockInvalid ? undefined : ru.tasks.timeBlockHint} error={blockInvalid ? ru.tasks.blockError : undefined}>
        {draft.blockDate ? (
          <div className="space-y-2 rounded-lg border border-border p-2.5">
            <DateField
              ariaLabel={ru.events.date}
              value={draft.blockDate}
              onChange={(blockDate) => set({ blockDate })}
              clearable={false}
            />
            <div className="grid grid-cols-2 gap-2">
              <TimeField
                ariaLabel={ru.tasks.start}
                value={draft.blockStart}
                onChange={(blockStart) => set({ blockStart })}
                clearable={false}
              />
              <TimeField
                ariaLabel={ru.tasks.end}
                value={draft.blockEnd}
                onChange={(blockEnd) => set({ blockEnd })}
                clearable={false}
                invalid={blockInvalid}
              />
            </div>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => set(defaultBlock())}>
            <CalendarPlus size={15} />
            {ru.common.add}
          </Button>
        )}
      </Field>
      {draft.blockDate && (
        <button type="button" onClick={() => set({ blockDate: '', blockStart: '', blockEnd: '' })} className="-mt-2 text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline">
          {ru.common.delete}
        </button>
      )}
      <Field label={ru.tasks.tags}>
        <TagInput
          value={draft.tags}
          onChange={(tags) => set({ tags })}
          suggestions={tagNames}
          placeholder={ru.tasks.tagsPlaceholder}
        />
      </Field>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface/60 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-medium">{ru.tasks.inbox}</p>
          <p className="text-xs text-muted-foreground">{ru.tasks.inboxHint}</p>
        </div>
        <Switch
          aria-label={ru.tasks.inbox}
          checked={draft.inbox ?? isAutoInbox(draft)}
          onCheckedChange={(checked) => set({ inbox: checked })}
        />
      </div>
    </div>
  );
}

/** Карточка задачи: создание (кнопка «Создать») или редактирование с автосохранением. */
export function TaskDialog({ open, onOpenChange, task, defaults }: TaskDialogProps) {
  if (task) return <EditTask key={task.id} open={open} onOpenChange={onOpenChange} task={task} />;
  return <CreateTask key={open ? 'new' : 'closed'} open={open} onOpenChange={onOpenChange} defaults={defaults} />;
}

function CreateTask({ open, onOpenChange, defaults }: { open: boolean; onOpenChange: (open: boolean) => void; defaults?: TaskDialogProps['defaults'] }) {
  const projects = useProjects();
  const tags = useTags();
  const create = useCreateTask(true);
  const [draft, setDraft] = useState<TaskDraft>(() => emptyDraft(defaults));
  const fieldErrors = create.error instanceof ApiError ? create.error.fieldErrors : {};
  const blockInvalid = Boolean(draft.blockDate) && !validBlock(draft);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft.title.trim() === '' || blockInvalid) return;
    create.mutate(toInput(draft), {
      onSuccess: () => {
        toast.success(ru.tasks.created);
        onOpenChange(false);
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!create.isPending) onOpenChange(next);
      }}
      title={ru.tasks.newTask}
      size="lg"
      dismissible={!create.isPending}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>
            {ru.common.cancel}
          </Button>
          <Button type="submit" form="task-create-form" disabled={create.isPending || draft.title.trim() === '' || blockInvalid}>
            {create.isPending && <Spinner />}
            {ru.common.create}
          </Button>
        </>
      }
    >
      <form id="task-create-form" onSubmit={submit} className="grid gap-6 md:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-4">
          <Field error={fieldErrors.title}>
            <Input
              autoFocus
              aria-label={ru.tasks.titlePlaceholder}
              value={draft.title}
              onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
              placeholder={ru.tasks.titlePlaceholder}
              className="h-11 text-base font-medium"
            />
          </Field>
          <Field error={fieldErrors.description}>
            <Textarea
              aria-label={ru.tasks.description}
              rows={8}
              value={draft.description}
              onChange={(event) => setDraft((prev) => ({ ...prev, description: event.target.value }))}
              placeholder={ru.tasks.descriptionPlaceholder}
            />
          </Field>
        </div>
        <TaskFields
          draft={draft}
          set={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
          projects={projects.data}
          tagNames={(tags.data ?? []).map((tag) => tag.name)}
          blockInvalid={blockInvalid}
        />
      </form>
    </Dialog>
  );
}

function EditTask({ open, onOpenChange, task }: { open: boolean; onOpenChange: (open: boolean) => void; task: Task }) {
  const queryClient = useQueryClient();
  const detail = useTask(task.id);
  const projects = useProjects();
  const tags = useTags();
  const update = useUpdateTask(true);
  const remove = useDeleteTask();
  const createSubtask = useCreateTask(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  // Цель правки фиксируется при открытии: после создания исключения серия сдвигается на следующий повтор.
  const [series] = useState(() => Boolean(task.rrule && task.occurrenceDate));
  const [occurrenceDate] = useState(() => task.occurrenceDate ?? undefined);
  const [scope, setScope] = useState<Scope>('one');

  const current = detail.data?.task ?? task;
  // Подзадачи — в порядке создания: завершение не должно переставлять их в списке
  const subtasks = [...(detail.data?.subtasks ?? [])].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  const source = `${current.id}:${current.updatedAt}`;
  const textSource = `${current.title}\u0000${current.description}`;

  const [draftSource, setDraftSource] = useState(source);
  const [draft, setDraft] = useState<TaskDraft>(() => draftFromTask(task));
  const [titleSource, setTitleSource] = useState(textSource);
  const [titleDraft, setTitleDraft] = useState(task.title);
  const [descriptionDraft, setDescriptionDraft] = useState(task.description);
  // Последние отправленные на сервер заголовок и описание — чтобы не слать один и тот же патч дважды
  const [savedText, setSavedText] = useState(() => ({ title: task.title, description: task.description }));

  // Задача изменилась на сервере — черновик следует за ней (недозаполненный тайм-блок не теряется)
  if (draftSource !== source) {
    setDraftSource(source);
    const fresh = draftFromTask(current);
    const keepBlock = draft.blockDate !== '' && !validBlock(draft);
    setDraft(keepBlock ? { ...fresh, blockDate: draft.blockDate, blockStart: draft.blockStart, blockEnd: draft.blockEnd } : fresh);
  }
  if (titleSource !== textSource) {
    setTitleSource(textSource);
    setTitleDraft(current.title);
    setDescriptionDraft(current.description);
    setSavedText({ title: current.title, description: current.description });
  }

  const save = (patch: TaskUpdateInput) => {
    const scoped: TaskUpdateInput = !series
      ? patch
      : scope === 'all'
        ? { ...patch, scope: 'all' }
        : { ...patch, scope: 'one', occurrenceDate };
    update.mutate({ id: current.id, patch: scoped });
  };

  const change = (patch: Partial<TaskDraft>) => {
    const merged = { ...draft, ...patch };
    setDraft(merged);
    const server = patchFrom(merged, patch);
    if (Object.keys(server).length > 0) save(server);
  };

  const commitTitle = () => {
    const title = titleDraft.trim();
    if (title === '') {
      setTitleDraft(current.title);
      return;
    }
    if (title === savedText.title) return;
    setSavedText((prev) => ({ ...prev, title }));
    save({ title });
  };

  const commitDescription = () => {
    if (descriptionDraft === savedText.description) return;
    setSavedText((prev) => ({ ...prev, description: descriptionDraft }));
    save({ description: descriptionDraft });
  };

  // Кнопка «Сохранить»: досылает несохранённые заголовок и описание и закрывает окно
  const saveAndClose = () => {
    const title = titleDraft.trim();
    const patch: TaskUpdateInput = {};
    if (title !== '' && title !== savedText.title) patch.title = title;
    if (descriptionDraft !== savedText.description) patch.description = descriptionDraft;
    if (Object.keys(patch).length > 0) {
      setSavedText((prev) => ({ ...prev, ...patch }));
      save(patch);
    }
    onOpenChange(false);
  };

  const addSubtask = () => {
    const title = subtaskTitle.trim();
    if (title === '') return;
    createSubtask.mutate(
      { title, parentId: current.id, projectId: current.projectId },
      {
        onSuccess: (created) => {
          setSubtaskTitle('');
          queryClient.setQueryData(keys.task(current.id), (old: { task: Task; subtasks: Task[] } | undefined) =>
            old ? { ...old, subtasks: [...old.subtasks, created] } : old,
          );
        },
      },
    );
  };

  const doneSubtasks = subtasks.filter((subtask) => subtask.status === 'done').length;
  const blockInvalid = Boolean(draft.blockDate) && !validBlock(draft);
  const error = update.error ?? remove.error ?? createSubtask.error;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!remove.isPending) onOpenChange(next);
        }}
        title={current.title || ru.tasks.newTask}
        hideTitle
        size="lg"
        footer={
          <>
            <Button
              variant="ghost"
              className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 size={16} />
              {series ? (scope === 'all' ? ru.tasks.deleteAll : ru.tasks.deleteThis) : ru.common.delete}
            </Button>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {ru.common.close}
            </Button>
            <Button onClick={saveAndClose}>{ru.common.save}</Button>
          </>
        }
      >
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_260px]">
          <div className="space-y-4">
            {series && (
              <div className="rounded-lg border border-border bg-surface/60 p-3">
                <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                  <Repeat size={14} />
                  {ru.tasks.seriesTitle}
                </p>
                <Segmented
                  ariaLabel={ru.tasks.seriesQuestion}
                  value={scope}
                  onChange={setScope}
                  options={SCOPE_OPTIONS}
                  className="w-full [&>*]:flex-1"
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {scope === 'one' ? ru.tasks.scopeThisHint : ru.tasks.scopeAllHint}
                </p>
              </div>
            )}
            <div className="flex items-start gap-3">
              <TaskCheckbox task={series ? { ...current, occurrenceDate: occurrenceDate ?? null } : current} size={22} className="mt-1" />
              <input
                aria-label={ru.tasks.titlePlaceholder}
                value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={commitTitle}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
                placeholder={ru.tasks.titlePlaceholder}
                className="w-full bg-transparent text-lg font-semibold outline-none placeholder:text-muted-foreground"
              />
            </div>
            <Textarea
              aria-label={ru.tasks.description}
              rows={6}
              value={descriptionDraft}
              onChange={(event) => setDescriptionDraft(event.target.value)}
              onBlur={commitDescription}
              placeholder={ru.tasks.descriptionPlaceholder}
            />

            <section aria-label={ru.tasks.subtasks}>
              <h3 className="mb-2 flex items-center justify-between text-sm font-medium">
                <span>{ru.tasks.subtasks}</span>
                {subtasks.length > 0 && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {formatTemplate(ru.tasks.subtasksProgress, { done: doneSubtasks, total: subtasks.length })}
                  </span>
                )}
              </h3>
              {subtasks.length > 0 && (
                <>
                  <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.round((doneSubtasks / subtasks.length) * 100)}%` }}
                    />
                  </div>
                  <ul className="mb-1">
                    {subtasks.map((subtask) => (
                      <li key={subtask.id} className="flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-muted/60">
                        <TaskCheckbox task={subtask} />
                        <span className={cn('text-sm', subtask.status === 'done' && 'text-muted-foreground line-through')}>
                          {subtask.title}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  addSubtask();
                }}
                className="flex items-center gap-2"
              >
                <Plus size={16} className="shrink-0 text-muted-foreground" />
                <Input
                  aria-label={ru.tasks.addSubtask}
                  value={subtaskTitle}
                  onChange={(event) => setSubtaskTitle(event.target.value)}
                  placeholder={ru.tasks.addSubtaskHint}
                  className="h-8 border-transparent bg-transparent focus:border-border"
                />
              </form>
            </section>
          </div>

          <TaskFields
            draft={draft}
            set={change}
            projects={projects.data}
            tagNames={(tags.data ?? []).map((tag) => tag.name)}
            blockInvalid={blockInvalid}
            showStatus={current.status === 'todo' || current.status === 'doing'}
          />
        </div>
        {error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(error)}
          </p>
        )}
      </Dialog>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={
          series
            ? scope === 'all'
              ? ru.tasks.deleteAll
              : ru.tasks.deleteThis
            : ru.tasks.deleteConfirm
        }
        confirmLabel={ru.common.delete}
        danger
        pending={remove.isPending}
        onConfirm={() => {
          const done = () => {
            toast(ru.tasks.deleted);
            onOpenChange(false);
          };
          if (!series) remove.mutate([current.id], { onSuccess: done });
          else if (scope === 'all') remove.mutate([current.id, 'all'], { onSuccess: done });
          else remove.mutate([current.id, 'one', occurrenceDate], { onSuccess: done });
        }}
      />
    </>
  );
}
