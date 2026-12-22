import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { format } from 'date-fns';
import { Check, Inbox, MapPin, Pin, Plus, Sparkles } from 'lucide-react';
import { toLocalDate } from '@shared/recurrence';
import type { EventItem, Task } from '@shared/types';
import { EventDialog } from '@/components/events/EventDialog';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { ProjectDot, TagChips, TaskCheckbox } from '@/components/tasks/TaskBits';
import { Badge, Button, ErrorState, Spinner } from '@/components/ui/primitives';
import { WeatherPanel } from '@/components/weather/WeatherPanel';
import { formatLongDate } from '@/lib/dates';
import { eventColor, eventEnd, eventStart } from '@/lib/events';
import { displayTitle, noteSnippet } from '@/lib/notes';
import { errorMessage } from '@/lib/notify';
import { useProjectLookup, useSettings, useToday, useToggleHabit } from '@/lib/queries';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';

/** Приветствие по времени суток. */
function greetingFor(hours: number): string {
  if (hours < 5) return ru.today.greetingNight;
  if (hours < 12) return ru.today.greetingMorning;
  if (hours < 18) return ru.today.greetingDay;
  return ru.today.greetingEvening;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

interface TimelineItem {
  key: string;
  minutes: number;
  timeLabel: string;
  event?: EventItem;
  task?: Task;
  block?: boolean;
}

/** «Сегодня»: приветствие, брифинг, повестка дня, просроченное, привычки, заметки и погода. */
export function TodayPage() {
  const today = useToday();
  const settings = useSettings();
  const projectOf = useProjectLookup();
  const toggleHabit = useToggleHabit();
  const [eventDialog, setEventDialog] = useState<{ open: boolean; event: EventItem | null }>({ open: false, event: null });
  const [taskDialog, setTaskDialog] = useState<{ open: boolean; task: Task | null }>({ open: false, task: null });

  const now = new Date();
  const name = settings.data?.userName.trim() ?? '';
  const greeting = `${greetingFor(now.getHours())}${name ? `, ${name}` : ''}!`;

  const data = today.data;
  const timeline = useMemo<TimelineItem[]>(() => {
    if (!data) return [];
    const items: TimelineItem[] = [];
    for (const event of data.events) {
      const start = eventStart(event);
      const end = eventEnd(event);
      const minutes = event.allDay ? -1 : start.getHours() * 60 + start.getMinutes();
      items.push({
        key: `event:${event.id}:${event.recurrenceId ?? ''}`,
        minutes,
        timeLabel: event.allDay ? ru.common.allDay : `${format(start, 'HH:mm')}–${format(end, 'HH:mm')}`,
        event,
      });
    }
    for (const task of data.tasks) {
      const hasBlock = Boolean(task.scheduledStart && toLocalDate(new Date(task.scheduledStart)) === data.date);
      if (hasBlock && task.scheduledStart) {
        const start = new Date(task.scheduledStart);
        const end = task.scheduledEnd ? new Date(task.scheduledEnd) : null;
        items.push({
          key: `task:${task.id}`,
          minutes: start.getHours() * 60 + start.getMinutes(),
          timeLabel: end ? `${format(start, 'HH:mm')}–${format(end, 'HH:mm')}` : format(start, 'HH:mm'),
          task,
          block: true,
        });
      } else {
        const [h = 0, m = 0] = (task.dueTime ?? '').split(':').map(Number);
        items.push({
          key: `task:${task.id}`,
          minutes: task.dueTime ? h * 60 + m : 24 * 60,
          timeLabel: task.dueTime ?? ru.today.noTime,
          task,
        });
      }
    }
    return items.sort((a, b) => a.minutes - b.minutes);
  }, [data]);

  const projectInfo = (id: string | null) => {
    const project = id ? projectOf(id) : undefined;
    return project ? { title: project.title, color: project.color } : null;
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{greeting}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{capitalize(formatLongDate(now))}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setEventDialog({ open: true, event: null })}>
            <Plus size={16} />
            {ru.today.newEvent}
          </Button>
          <Button variant="outline" onClick={() => setTaskDialog({ open: true, task: null })}>
            <Plus size={16} />
            {ru.today.newTask}
          </Button>
        </div>
      </div>

      {today.isPending ? (
        <Spinner className="m-8" />
      ) : today.isError ? (
        <ErrorState
          message={ru.common.loadingError}
          detail={errorMessage(today.error)}
          onRetry={() => void today.refetch()}
        />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <Sparkles size={15} className="text-indigo-500" />
                {ru.today.briefing}
              </h2>
              <ul className="mt-3 space-y-1.5">
                {today.data.briefing.map((line, index) => (
                  <li key={index} className="flex gap-2 text-sm">
                    <span aria-hidden="true" className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
              <h2 className="text-base font-semibold">{ru.today.agenda}</h2>
              {timeline.length === 0 ? (
                <div className="mt-4 rounded-lg border border-dashed border-border p-6 text-center">
                  <p className="text-sm font-medium">{ru.today.agendaEmpty}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{ru.today.agendaEmptyHint}</p>
                </div>
              ) : (
                <ol className="mt-4 space-y-2">
                  {timeline.map((item) => (
                    <li key={item.key} className="grid grid-cols-[64px_minmax(0,1fr)] gap-3">
                      <span className="pt-2.5 text-right text-xs tabular-nums text-muted-foreground">{item.timeLabel}</span>
                      <div className="relative border-l-2 border-border pl-4">
                        {item.event ? (
                          <EventEntry
                            event={item.event}
                            color={eventColor(item.event, projectOf)}
                            project={projectInfo(item.event.projectId)}
                            onOpen={(event) => setEventDialog({ open: true, event })}
                          />
                        ) : item.task ? (
                          <TaskEntry
                            task={item.task}
                            block={item.block}
                            project={projectInfo(item.task.projectId)}
                            onOpen={(task) => setTaskDialog({ open: true, task })}
                          />
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {today.data.overdue.length > 0 && (
              <section className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:p-5">
                <h2 className="text-base font-semibold text-destructive">
                  {`${ru.today.overdue} · ${today.data.overdue.length}`}
                </h2>
                <ul className="mt-2 space-y-1">
                  {today.data.overdue.map((task) => (
                    <li key={`${task.id}:${task.occurrenceDate ?? ''}`}>
                      <TaskEntry
                        task={task}
                        project={projectInfo(task.projectId)}
                        onOpen={(next) => setTaskDialog({ open: true, task: next })}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">{ru.today.habits}</h2>
                {today.data.habits.length > 0 && (
                  <span className="text-xs text-muted-foreground">{`${habitsDone(today.data.habits, today.data.date)} из ${today.data.habits.length}`}</span>
                )}
              </div>
              {today.data.habits.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">{ru.today.habitsEmpty}</p>
              ) : (
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {today.data.habits.map((habit) => {
                    const checked = habit.checks.includes(today.data.date);
                    return (
                      <li key={habit.id}>
                        <button
                          type="button"
                          disabled={toggleHabit.isPending}
                          aria-pressed={checked}
                          onClick={() => toggleHabit.mutate([habit.id, today.data.date, !checked])}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:opacity-60',
                            checked
                              ? 'border-primary/40 bg-accent text-accent-foreground'
                              : 'border-border hover:bg-muted',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2',
                              checked ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40',
                            )}
                          >
                            {checked && <Check size={12} strokeWidth={3} />}
                          </span>
                          {habit.emoji && <span aria-hidden="true">{habit.emoji}</span>}
                          <span className="min-w-0 flex-1 truncate">{habit.title}</span>
                          {habit.streak > 0 && (
                            <span className="shrink-0 text-xs text-muted-foreground">{`${habit.streak} 🔥`}</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {today.data.inboxCount >= 5 && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/60 px-4 py-3 text-sm">
                <Inbox size={16} className="shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">{ru.today.inboxHint.replace('{count}', String(today.data.inboxCount))}</span>
                <Link to="/tasks?scope=inbox" className="text-sm font-medium text-primary hover:underline">
                  {ru.today.inboxAction}
                </Link>
              </div>
            )}
          </div>

          <aside className="space-y-5">
            <WeatherPanel />
            <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Pin size={15} className="text-muted-foreground" />
                {ru.today.pinnedNotes}
              </h2>
              {today.data.pinnedNotes.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">{ru.today.pinnedEmpty}</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {today.data.pinnedNotes.map((note) => {
                    const project = projectInfo(note.projectId);
                    return (
                      <li key={note.id}>
                        <Link
                          to={`/notes/${note.id}`}
                          className="block rounded-lg border border-border bg-background/60 px-3 py-2 transition-colors hover:bg-muted"
                        >
                          <span className="block truncate text-sm font-medium">{displayTitle(note)}</span>
                          {project && (
                            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                              <ProjectDot color={project.color} size={7} />
                              {project.title}
                            </span>
                          )}
                          {noteSnippet(note, 80) && (
                            <span className="mt-0.5 block truncate text-xs text-muted-foreground">{noteSnippet(note, 80)}</span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </aside>
        </div>
      )}

      <EventDialog
        open={eventDialog.open}
        onOpenChange={(open) => setEventDialog({ open, event: open ? eventDialog.event : null })}
        event={eventDialog.event}
      />
      <TaskDialog
        open={taskDialog.open}
        onOpenChange={(open) => setTaskDialog({ open, task: open ? taskDialog.task : null })}
        task={taskDialog.task}
      />
    </div>
  );
}

function habitsDone(habits: Array<{ checks: string[] }>, date: string): number {
  return habits.filter((habit) => habit.checks.includes(date)).length;
}

function EventEntry({
  event,
  color,
  project,
  onOpen,
}: {
  event: EventItem;
  color: string;
  project: { title: string; color: string } | null;
  onOpen: (event: EventItem) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(event)}
      className="relative w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-left transition-colors hover:bg-muted"
    >
      <span aria-hidden="true" className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full" style={{ backgroundColor: color }} />
      <span className="flex flex-wrap items-center gap-1.5 pl-1.5">
        <span className="truncate text-sm font-medium">{event.title}</span>
        {event.kind === 'meeting' && <Badge tone="primary">{ru.events.meeting}</Badge>}
        {event.allDay && <Badge>{ru.common.allDay}</Badge>}
        {event.status === 'done' && <Badge>{ru.events.done}</Badge>}
      </span>
      {(project || event.location) && (
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-1.5 text-xs text-muted-foreground">
          {project && (
            <span className="inline-flex items-center gap-1.5">
              <ProjectDot color={project.color} size={7} />
              {project.title}
            </span>
          )}
          {event.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} />
              {event.location}
            </span>
          )}
        </span>
      )}
    </button>
  );
}

function TaskEntry({
  task,
  block = false,
  project,
  onOpen,
}: {
  task: Task;
  block?: boolean;
  project: { title: string; color: string } | null;
  onOpen: (task: Task) => void;
}) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-border bg-background/60 px-3 py-1.5">
      <TaskCheckbox task={task} className="mt-1" />
      <button
        type="button"
        onClick={() => onOpen(task)}
        className="min-w-0 flex-1 rounded py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="truncate text-sm">{task.title}</span>
          {block && <Badge>{ru.today.block}</Badge>}
        </span>
        {(project || task.tags.length > 0) && (
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {project && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <ProjectDot color={project.color} size={7} />
                {project.title}
              </span>
            )}
            <TagChips tags={task.tags} />
          </span>
        )}
      </button>
    </div>
  );
}
