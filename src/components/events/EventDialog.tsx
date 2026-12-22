import { Fragment, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { FileText, Plus, Repeat, Trash2, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { DEFAULT_REMINDER_OPTIONS } from '@shared/constants';
import { RECURRENCE_NONE, RECURRENCE_PRESETS, describeRRule, toLocalDate, toLocalTime } from '@shared/recurrence';
import type { EventCreateInput } from '@shared/schemas';
import type { EventItem, EventKind, EventParticipant } from '@shared/types';
import { TagInput } from '@/components/common/TagInput';
import { MeetingMinutesSection } from '@/components/events/MeetingMinutesSection';
import { DateField, TimeField } from '@/components/ui/dateTime';
import { ChoiceChips, SimpleSelect, Switch } from '@/components/ui/forms';
import { ConfirmDialog, Dialog } from '@/components/ui/overlays';
import { Button, Field, Input, Spinner, Textarea } from '@/components/ui/primitives';
import { Segmented } from '@/components/ui/tabs';
import { roundUp, toMoment } from '@/lib/dates';
import { inSeries, occurrenceOf } from '@/lib/events';
import { displayTitle } from '@/lib/notes';
import { ru, formatTemplate } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import {
  useCreateEvent,
  useCreateNote,
  useDeleteEvent,
  useEventNotes,
  useProjects,
  useSetLink,
  useSettings,
  useTags,
  useUpdateEvent,
} from '@/lib/queries';

const NO_PROJECT = '__none';
/** Напоминание для события на весь день: 9:00 того же дня (в минутах от полуночи). */
const ALL_DAY_NINE = 540;

type Scope = 'one' | 'all';

const SCOPE_OPTIONS = [
  { value: 'one', label: ru.events.scopeThis },
  { value: 'all', label: ru.events.scopeAll },
] as const;

const KIND_OPTIONS: ReadonlyArray<{ value: EventKind; label: string }> = [
  { value: 'event', label: ru.events.event },
  { value: 'meeting', label: ru.events.meeting },
];

const REPEAT_OPTIONS = [
  { value: RECURRENCE_NONE, label: describeRRule(null) },
  ...RECURRENCE_PRESETS.map((preset) => ({ value: preset.value, label: preset.label })),
];

const ALL_DAY_REMINDERS: ReadonlyArray<number> = [540, 720, 1080, 1980];

export interface EventDefaults {
  kind?: EventKind;
  /** Начало нового события; конец — через час */
  start?: Date;
  end?: Date;
  allDay?: boolean;
  projectId?: string | null;
}

/** Форма события в том виде, в каком её редактируют: дата и время по отдельности. */
interface EventDraft {
  title: string;
  kind: EventKind;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  videoUrl: string;
  description: string;
  projectId: string | null;
  reminders: number[];
  rrule: string;
  agenda: string;
  participants: EventParticipant[];
  tags: string[];
}

interface EventDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Событие для редактирования (может быть повтором серии); без него создаётся новое */
  event?: EventItem | null;
  defaults?: EventDefaults;
}

function clock(minutes: number): string {
  const withinDay = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(withinDay / 60)).padStart(2, '0')}:${String(withinDay % 60).padStart(2, '0')}`;
}

function reminderLabel(minutes: number, allDay: boolean): string {
  if (allDay) {
    const time = clock(minutes);
    return minutes >= 1440
      ? formatTemplate(ru.events.reminderDayBeforeAt, { time })
      : formatTemplate(ru.events.reminderAt, { time });
  }
  if (minutes === 0) return ru.settings.reminderAtStart;
  if (minutes === 60) return ru.events.reminderHourBefore;
  if (minutes === 1440) return ru.settings.reminderDayBefore;
  return formatTemplate(ru.settings.reminderMinutes, { minutes });
}

function reminderOptions(current: ReadonlyArray<number>, allDay: boolean): Array<{ value: number; label: string }> {
  const base = allDay ? ALL_DAY_REMINDERS : DEFAULT_REMINDER_OPTIONS;
  const values = Array.from(new Set<number>([...base, ...current])).sort((a, b) => a - b);
  return values.map((value) => ({ value, label: reminderLabel(value, allDay) }));
}

function defaultReminders(allDay: boolean, timed: number[]): number[] {
  return allDay ? [ALL_DAY_NINE] : timed;
}

function newDraft(defaults: EventDefaults | undefined, timedReminders: number[], now = new Date()): EventDraft {
  const start = defaults?.start ?? roundUp(now, 30);
  const end = defaults?.end ?? new Date(start.getTime() + 60 * 60000);
  const allDay = defaults?.allDay ?? false;
  return {
    title: '',
    kind: defaults?.kind ?? 'event',
    allDay,
    startDate: toLocalDate(start),
    startTime: allDay ? '' : toLocalTime(start),
    endDate: toLocalDate(end),
    endTime: allDay ? '' : toLocalTime(end),
    location: '',
    videoUrl: '',
    description: '',
    projectId: defaults?.projectId ?? null,
    reminders: defaultReminders(allDay, timedReminders),
    rrule: '',
    agenda: '',
    participants: [],
    tags: [],
  };
}

function draftFromEvent(event: EventItem): EventDraft {
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  return {
    title: event.title,
    kind: event.kind,
    allDay: event.allDay,
    // У события на весь день startAt и endAt — уже даты
    startDate: event.allDay ? event.startAt : toLocalDate(start),
    startTime: event.allDay ? '' : toLocalTime(start),
    endDate: event.allDay ? event.endAt : toLocalDate(end),
    endTime: event.allDay ? '' : toLocalTime(end),
    location: event.location ?? '',
    videoUrl: event.videoUrl ?? '',
    description: event.description,
    projectId: event.projectId,
    reminders: event.reminders,
    rrule: event.rrule ?? '',
    agenda: event.agenda,
    participants: event.participants.map((participant) => ({ ...participant })),
    tags: event.tags.map((tag) => tag.name),
  };
}

function toInput(draft: EventDraft): EventCreateInput {
  const common = {
    title: draft.title.trim(),
    kind: draft.kind,
    allDay: draft.allDay,
    description: draft.description,
    location: draft.location.trim() || null,
    videoUrl: draft.videoUrl.trim() || null,
    projectId: draft.projectId,
    reminders: [...draft.reminders].sort((a, b) => a - b),
    rrule: draft.rrule || null,
    agenda: draft.agenda,
    participants: draft.participants
      .map((participant) => ({ ...participant, name: participant.name.trim(), role: participant.role?.trim() || undefined }))
      .filter((participant) => participant.name !== ''),
    tags: draft.tags,
  };
  if (draft.allDay) {
    const endDate = draft.endDate && draft.endDate >= draft.startDate ? draft.endDate : draft.startDate;
    return { ...common, startAt: draft.startDate, endAt: endDate };
  }
  return {
    ...common,
    startAt: toMoment(draft.startDate, draft.startTime || '00:00').toISOString(),
    endAt: toMoment(draft.endDate || draft.startDate, draft.endTime || '23:59').toISOString(),
  };
}

/** Правка начала: длительность сохраняется, конец сдвигается вместе с началом. */
function withStart(draft: EventDraft, startDate: string, startTime: string): Partial<EventDraft> {
  let endDate = draft.endDate;
  let endTime = draft.endTime;
  if (draft.startDate && draft.startTime && draft.endDate && draft.endTime && startDate && startTime) {
    const duration = toMoment(draft.endDate, draft.endTime).getTime() - toMoment(draft.startDate, draft.startTime).getTime();
    const end = new Date(toMoment(startDate, startTime).getTime() + duration);
    endDate = toLocalDate(end);
    endTime = toLocalTime(end);
  }
  return { startDate, startTime, endDate, endTime };
}

/** Конец строго позже начала; пока время не заполнено, ошибки нет */
function timeOrderOk(draft: EventDraft): boolean {
  if (draft.allDay || draft.startTime === '' || draft.endTime === '') return true;
  return toMoment(draft.endDate || draft.startDate, draft.endTime) > toMoment(draft.startDate, draft.startTime);
}

function isValid(draft: EventDraft): boolean {
  if (draft.title.trim() === '' || draft.startDate === '') return false;
  if (draft.allDay) return true;
  return draft.startTime !== '' && draft.endTime !== '' && timeOrderOk(draft);
}

interface EventFieldsProps {
  draft: EventDraft;
  set: (patch: Partial<EventDraft>) => void;
  projects: ReadonlyArray<{ id: string; title: string }> | undefined;
  tagNames: ReadonlyArray<string>;
  /** Напоминания по умолчанию из настроек — при снятии «весь день» */
  timedReminders: number[];
  /** Ошибка времени: конец не позже начала */
  timeInvalid: boolean;
}

function EventFields({ draft, set, projects, tagNames, timedReminders, timeInvalid }: EventFieldsProps) {
  const setParticipant = (index: number, patch: Partial<EventParticipant>) =>
    set({ participants: draft.participants.map((participant, i) => (i === index ? { ...participant, ...patch } : participant)) });

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_250px]">
      <div className="space-y-4">
        <Field label={ru.events.title}>
          <Input
            aria-label={ru.events.title}
            value={draft.title}
            onChange={(event) => set({ title: event.target.value })}
            placeholder={ru.events.titlePlaceholder}
            maxLength={300}
            className="h-11 text-base font-medium"
          />
        </Field>
        <Segmented ariaLabel={ru.events.kind} value={draft.kind} onChange={(kind) => set({ kind })} options={KIND_OPTIONS} />
        <div className="flex items-center gap-2.5">
          <Switch
            id="event-allday"
            checked={draft.allDay}
            onCheckedChange={(checked) => set({ allDay: checked, reminders: defaultReminders(checked, timedReminders) })}
          />
          <label htmlFor="event-allday" className="text-sm font-medium">
            {ru.events.allDay}
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {draft.allDay ? (
            <Fragment key="allday">
              <Field label={ru.events.start}>
                <DateField
                  ariaLabel={ru.events.date}
                  value={draft.startDate}
                  onChange={(startDate) =>
                    set({ startDate, endDate: startDate && draft.endDate < startDate ? startDate : draft.endDate })
                  }
                  clearable={false}
                />
              </Field>
              <Field label={ru.events.end}>
                <DateField
                  ariaLabel={ru.events.date}
                  value={draft.endDate}
                  onChange={(endDate) => set({ endDate })}
                  clearable={false}
                />
              </Field>
            </Fragment>
          ) : (
            <Fragment key="timed">
              <Field label={ru.events.start}>
                <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
                  <DateField
                    ariaLabel={ru.events.date}
                    value={draft.startDate}
                    onChange={(startDate) => set(withStart(draft, startDate, draft.startTime || '00:00'))}
                    clearable={false}
                  />
                  <TimeField
                    ariaLabel={ru.events.start}
                    value={draft.startTime}
                    onChange={(startTime) => set(withStart(draft, draft.startDate, startTime))}
                    clearable={false}
                  />
                </div>
              </Field>
              <Field label={ru.events.end} error={timeInvalid ? ru.events.timeError : undefined}>
                <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
                  <DateField
                    ariaLabel={ru.events.date}
                    value={draft.endDate || draft.startDate}
                    onChange={(endDate) => set({ endDate })}
                    clearable={false}
                  />
                  <TimeField
                    ariaLabel={ru.events.end}
                    value={draft.endTime}
                    invalid={timeInvalid}
                    onChange={(endTime) => set({ endTime })}
                    clearable={false}
                  />
                </div>
              </Field>
            </Fragment>
          )}
        </div>

        <Field label={ru.events.location}>
          <Input
            aria-label={ru.events.location}
            value={draft.location}
            onChange={(event) => set({ location: event.target.value })}
            placeholder={ru.events.locationPlaceholder}
            maxLength={300}
          />
        </Field>
        <Field label={ru.events.videoUrl}>
          <Input
            aria-label={ru.events.videoUrl}
            type="url"
            value={draft.videoUrl}
            onChange={(event) => set({ videoUrl: event.target.value })}
            placeholder={ru.events.videoUrlPlaceholder}
            maxLength={2000}
          />
        </Field>
        <Field label={ru.events.description}>
          <Textarea
            aria-label={ru.events.description}
            rows={3}
            value={draft.description}
            onChange={(event) => set({ description: event.target.value })}
            placeholder={ru.events.descriptionPlaceholder}
          />
        </Field>
        {draft.kind === 'meeting' && (
          <>
            <Field label={ru.events.agenda}>
              <Textarea
                aria-label={ru.events.agenda}
                rows={4}
                value={draft.agenda}
                onChange={(event) => set({ agenda: event.target.value })}
                placeholder={ru.events.agendaPlaceholder}
              />
            </Field>
            <Field label={ru.events.participants}>
              <ul className="space-y-1.5">
                {draft.participants.map((participant, index) => (
                  <li key={index} className="flex items-center gap-2">
                    <Input
                      aria-label={ru.events.participantName}
                      value={participant.name}
                      onChange={(event) => setParticipant(index, { name: event.target.value })}
                      placeholder={ru.events.participantName}
                      maxLength={120}
                    />
                    <Input
                      aria-label={ru.events.participantRole}
                      value={participant.role ?? ''}
                      onChange={(event) => setParticipant(index, { role: event.target.value })}
                      placeholder={ru.events.participantRole}
                      maxLength={60}
                      className="max-w-32"
                    />
                    <button
                      type="button"
                      aria-label={`${ru.common.delete}: ${participant.name || index + 1}`}
                      onClick={() => set({ participants: draft.participants.filter((_, i) => i !== index) })}
                      className="rounded p-1 text-muted-foreground hover:text-destructive"
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
              <Button
                variant="ghost"
                size="sm"
                className="mt-2"
                onClick={() => set({ participants: [...draft.participants, { name: '', role: '' }] })}
              >
                <UserPlus size={14} />
                {ru.events.addParticipant}
              </Button>
            </Field>
          </>
        )}
      </div>

      <div className="space-y-4">
        <Field label={ru.events.project}>
          <SimpleSelect
            aria-label={ru.events.project}
            value={draft.projectId ?? NO_PROJECT}
            onValueChange={(value) => set({ projectId: value === NO_PROJECT ? null : value })}
            options={[
              { value: NO_PROJECT, label: ru.events.noProject },
              ...(projects ?? []).map((project) => ({ value: project.id, label: project.title })),
            ]}
          />
        </Field>
        <Field label={ru.events.reminders}>
          <ChoiceChips
            ariaLabel={ru.events.reminders}
            options={reminderOptions(draft.reminders, draft.allDay)}
            value={draft.reminders}
            onChange={(reminders) => set({ reminders })}
          />
        </Field>
        <Field label={ru.events.repeat}>
          <SimpleSelect
            aria-label={ru.events.repeat}
            value={draft.rrule || RECURRENCE_NONE}
            onValueChange={(value) => set({ rrule: value === RECURRENCE_NONE ? '' : value })}
            options={REPEAT_OPTIONS}
          />
        </Field>
        <Field label={ru.events.tags}>
          <TagInput
            value={draft.tags}
            onChange={(tags) => set({ tags })}
            suggestions={tagNames}
            placeholder={ru.events.tags}
          />
        </Field>
      </div>
    </div>
  );
}

/** Событие или встреча: создание и редактирование с выбором «только это / всю серию». */
export function EventDialog({ open, onOpenChange, event, defaults }: EventDialogProps) {
  if (event) return <EditEvent key={`${event.id}:${event.recurrenceId ?? ''}`} open={open} onOpenChange={onOpenChange} event={event} />;
  return <CreateEvent key={open ? 'new' : 'closed'} open={open} onOpenChange={onOpenChange} defaults={defaults} />;
}

function useReferenceData() {
  const projects = useProjects();
  const tags = useTags();
  const settings = useSettings();
  return {
    projects: projects.data,
    tagNames: (tags.data ?? []).map((tag) => tag.name),
    timedReminders: settings.data?.defaultReminders ?? [10],
  };
}

function CreateEvent({ open, onOpenChange, defaults }: { open: boolean; onOpenChange: (open: boolean) => void; defaults?: EventDefaults }) {
  const create = useCreateEvent(true);
  const { projects, tagNames, timedReminders } = useReferenceData();
  const [draft, setDraft] = useState<EventDraft>(() => newDraft(defaults, timedReminders));
  const valid = isValid(draft);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    create.mutate(toInput(draft), {
      onSuccess: () => {
        toast.success(ru.events.created);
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
      title={draft.kind === 'meeting' ? ru.events.newMeeting : ru.events.newEvent}
      size="lg"
      dismissible={!create.isPending}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>
            {ru.common.cancel}
          </Button>
          <Button type="submit" form="event-create-form" disabled={create.isPending || !valid}>
            {create.isPending && <Spinner />}
            {ru.common.create}
          </Button>
        </>
      }
    >
      <form id="event-create-form" onSubmit={submit} className="space-y-3">
        <EventFields
          draft={draft}
          set={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
          projects={projects}
          tagNames={tagNames}
          timedReminders={timedReminders}
          timeInvalid={!timeOrderOk(draft)}
        />
        {create.error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(create.error)}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function EditEvent({ open, onOpenChange, event }: { open: boolean; onOpenChange: (open: boolean) => void; event: EventItem }) {
  const navigate = useNavigate();
  const update = useUpdateEvent(true);
  const remove = useDeleteEvent();
  const createNote = useCreateNote();
  const setLink = useSetLink();
  const { projects, tagNames, timedReminders } = useReferenceData();
  const [draft, setDraft] = useState<EventDraft>(() => draftFromEvent(event));
  const [scope, setScope] = useState<Scope>('one');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const series = inSeries(event);
  const occurrence = occurrenceOf(event);
  const notes = useEventNotes(occurrence.id);
  const pending = update.isPending || remove.isPending;
  const valid = isValid(draft);
  const started = new Date(event.startAt) <= new Date();

  const close = () => onOpenChange(false);

  const save = () => {
    if (!valid) return;
    const input = toInput(draft);
    if (!series) update.mutate({ id: event.id, patch: input }, { onSuccess: close });
    else if (scope === 'all') update.mutate({ id: occurrence.id, patch: { ...input, scope: 'all' } }, { onSuccess: close });
    else update.mutate({ id: occurrence.id, patch: { ...input, scope: 'one', occurrenceStart: occurrence.occurrenceStart } }, { onSuccess: close });
  };

  const setStatus = (status: 'planned' | 'done') => {
    const patch = series
      ? { status, scope: 'one' as const, occurrenceStart: occurrence.occurrenceStart }
      : { status };
    update.mutate({ id: series ? occurrence.id : event.id, patch }, { onSuccess: close });
  };

  const deleteOne = () => {
    const done = () => {
      toast(ru.events.deleted);
      setConfirmDelete(false);
      close();
    };
    if (!series) remove.mutate([event.id], { onSuccess: done });
    else if (scope === 'all') remove.mutate([occurrence.id, 'all'], { onSuccess: done });
    else remove.mutate([occurrence.id, 'one', occurrence.occurrenceStart], { onSuccess: done });
  };

  const createMeetingNote = () => {
    createNote.mutate(
      { title: `${event.title} — ${ru.notes.meetingNote}`, body: '', projectId: event.projectId },
      {
        onSuccess: (note) =>
          setLink.mutate([{ type: 'event', id: occurrence.id }, { type: 'note', id: note.id }], {
            onSuccess: () => {
              close();
              void navigate(`/notes/${note.id}`);
            },
          }),
      },
    );
  };

  const error = update.error ?? remove.error ?? createNote.error;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!pending) onOpenChange(next);
        }}
        title={draft.kind === 'meeting' ? ru.events.editMeeting : ru.events.editEvent}
        size="lg"
        dismissible={!pending}
        footer={
          <>
            <Button variant="ghost" className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} />
              {series ? (scope === 'all' ? ru.events.deleteAll : ru.events.deleteThis) : ru.common.delete}
            </Button>
            <Button variant="outline" onClick={close}>
              {ru.common.close}
            </Button>
            <Button onClick={save} disabled={!valid || pending}>
              {update.isPending && <Spinner />}
              {ru.common.save}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {series && (
            <div className="rounded-lg border border-border bg-surface/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <Repeat size={14} />
                {ru.events.seriesTitle}
              </p>
              <Segmented
                ariaLabel={ru.events.seriesQuestion}
                value={scope}
                onChange={setScope}
                options={SCOPE_OPTIONS}
                className="w-full [&>*]:flex-1"
              />
              <p className="mt-2 text-xs text-muted-foreground">
                {scope === 'one' ? ru.events.scopeThisHint : ru.events.scopeAllHint}
              </p>
            </div>
          )}

          <EventFields
            draft={draft}
            set={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
            projects={projects}
            tagNames={tagNames}
            timedReminders={timedReminders}
            timeInvalid={!timeOrderOk(draft)}
          />

          {event.kind === 'meeting' && (
            <section aria-label={ru.events.openNote} className="rounded-lg border border-border p-3">
              <h3 className="mb-2 text-sm font-medium">{ru.events.openNote}</h3>
              {notes.data && notes.data.length > 0 && (
                <ul className="mb-2 space-y-0.5">
                  {notes.data.map((note) => (
                    <li key={note.id}>
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          void navigate(`/notes/${note.id}`);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                      >
                        <FileText size={14} className="shrink-0 text-muted-foreground" />
                        <span className="truncate">{displayTitle(note)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Button variant="outline" size="sm" onClick={createMeetingNote} disabled={createNote.isPending}>
                <Plus size={14} />
                {ru.events.createNote}
              </Button>
            </section>
          )}

          {event.kind === 'meeting' && <MeetingMinutesSection event={event} projectId={draft.projectId} />}

          {event.status === 'planned' && started && (
            <Button variant="outline" size="sm" onClick={() => setStatus('done')}>
              {ru.events.markDone}
            </Button>
          )}
          {event.status === 'done' && (
            <Button variant="outline" size="sm" onClick={() => setStatus('planned')}>
              {ru.events.restoreEvent}
            </Button>
          )}

          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(error)}
            </p>
          )}
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={series ? (scope === 'all' ? ru.events.deleteAll : ru.events.deleteThis) : ru.events.deleteConfirm}
        confirmLabel={ru.common.delete}
        danger
        pending={remove.isPending}
        onConfirm={deleteOne}
      />
    </>
  );
}
