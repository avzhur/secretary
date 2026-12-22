import { useEffect, useRef, useState } from 'react';
import { addDays } from 'date-fns';
import { useSearchParams } from 'react-router';
import { ChevronDown, ChevronLeft, ChevronRight, Download, Plus, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { toLocalDate } from '@shared/recurrence';
import type { EventUpdateInput } from '@shared/schemas';
import type { EventItem, EventKind, Task } from '@shared/types';
import { AgendaView } from '@/components/calendar/AgendaView';
import { MiniCalendar } from '@/components/calendar/MiniCalendar';
import { MonthView } from '@/components/calendar/MonthView';
import { TimeGrid } from '@/components/calendar/TimeGrid';
import { EventDialog } from '@/components/events/EventDialog';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { Button, ErrorState, Spinner } from '@/components/ui/primitives';
import { buttonVariants } from '@/components/ui/variants';
import { Popover } from '@/components/ui/overlays';
import { Segmented } from '@/components/ui/tabs';
import { atMinutes, CALENDAR_VIEWS, markedDays, periodTitle, resolveCalendarView, shiftPeriod, splitTasks, viewRange } from '@/lib/calendar';
import { daysBetween, noon, roundUp, shiftDays } from '@/lib/dates';
import { eventColor, inSeries, occurrenceOf } from '@/lib/events';
import { ru, formatTemplate } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { useEvents, useImportCalendar, useProjectLookup, useTasks, useUpdateEvent, useUpdateTask, useWeather } from '@/lib/queries';
import { useUiStore } from '@/stores/ui';

interface Slot {
  start: Date;
  end: Date;
  allDay: boolean;
  kind?: EventKind;
}

/** Перетаскивание повтора серии меняет только этот повтор. */
function useEventPatcher() {
  const updateEvent = useUpdateEvent();
  return (event: EventItem, patch: EventUpdateInput) => {
    if (inSeries(event)) {
      const occurrence = occurrenceOf(event);
      updateEvent.mutate({ id: occurrence.id, patch: { ...patch, scope: 'one', occurrenceStart: occurrence.occurrenceStart } });
    } else {
      updateEvent.mutate({ id: event.id, patch });
    }
  };
}

/** Календарь: месяц, две недели, неделя, день и повестка; в сетке события можно перетаскивать. */
export function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const savedView = useUiStore((state) => state.calendarView);
  const setCalendarView = useUiStore((state) => state.setCalendarView);
  const view = resolveCalendarView(params.get('view'), savedView);
  const dateParam = params.get('date') ?? '';
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? noon(dateParam) : new Date();
  const range = viewRange(view, anchor);

  const events = useEvents({ from: range.from, to: range.to });
  const tasks = useTasks({ from: range.from, to: range.to });
  const weather = useWeather();
  const lookup = useProjectLookup();
  const patchEvent = useEventPatcher();
  const updateTask = useUpdateTask();
  const importIcs = useImportCalendar();
  const fileInput = useRef<HTMLInputElement>(null);

  const [dialog, setDialog] = useState<{ open: boolean; event: EventItem | null; slot?: Slot }>({ open: false, event: null });
  const [taskDialog, setTaskDialog] = useState<{ open: boolean; task: Task | null }>({ open: false, task: null });
  const [pickerOpen, setPickerOpen] = useState(false);

  const patchParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || (key === 'view' && value === 'month')) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const go = (date: Date) => patchParams({ date: toLocalDate(date) });
  const shift = (direction: 1 | -1) => go(shiftPeriod(view, anchor, direction));
  const openDay = (date: Date) => patchParams({ view: 'day', date: toLocalDate(date) });

  // Стрелки влево и вправо листают период, если фокус не в поле ввода
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialog.open || taskDialog.open || pickerOpen || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="tablist"], [role="combobox"]')) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        shift(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        shift(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Команды палитры «Новое событие» / «Новая встреча»: /calendar?new=event|meeting
  const newKind = params.get('new');
  const fromUrl = newKind === 'event' || newKind === 'meeting';
  const urlStart = fromUrl ? roundUp(new Date(), 30) : null;
  const urlSlot: Slot | undefined =
    fromUrl && urlStart && (newKind === 'event' || newKind === 'meeting')
      ? { start: urlStart, end: new Date(urlStart.getTime() + 60 * 60000), allDay: false, kind: newKind }
      : undefined;
  const clearNewParam = () => {
    if (!params.has('new')) return;
    const next = new URLSearchParams(params);
    next.delete('new');
    setParams(next, { replace: true });
  };
  const onEventDialogChange = (open: boolean) => {
    if (open) {
      setDialog({ open: true, event: null });
      return;
    }
    setDialog({ open: false, event: null });
    clearNewParam();
  };

  const list = events.data ?? [];
  const { blocks, due } = splitTasks(tasks.data ?? []);
  const isGrid = view === 'week' || view === 'fortnight' || view === 'day';
  const marked = markedDays(list, due);
  const colorOf = (item: Parameters<typeof eventColor>[0]) => eventColor(item, lookup);
  const gridProps = {
    days: range.days,
    events: list,
    due,
    weather: weather.data,
    colorOf,
    onOpenEvent: (event: EventItem) => setDialog({ open: true, event }),
    onOpenTask: (task: Task) => setTaskDialog({ open: true, task }),
    onDayClick: openDay,
  };

  const createFromSlot = (slot: Slot) => setDialog({ open: true, event: null, slot });

  const onImportFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    try {
      const result = await importIcs.mutateAsync(await file.text());
      toast.success(formatTemplate(ru.calendar.importDone, { imported: result.imported, skipped: result.skipped }));
    } catch {
      // Ошибка уже показана всплывашкой
    }
  };

  /** Перетаскивание повтора повторяющейся задачи создаёт исключение только для этого повтора. */
  const patchTask = (task: Task, patch: Parameters<typeof updateTask.mutate>[0]['patch']) => {
    if (task.rrule && task.occurrenceDate) {
      updateTask.mutate({ id: task.id, patch: { ...patch, scope: 'one', occurrenceDate: task.occurrenceDate } });
    } else {
      updateTask.mutate({ id: task.id, patch });
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => patchParams({ date: '' })}>
          {ru.common.today}
        </Button>
        <Button variant="ghost" size="icon" aria-label={ru.calendar.previous} onClick={() => shift(-1)}>
          <ChevronLeft size={18} />
        </Button>
        <Button variant="ghost" size="icon" aria-label={ru.calendar.next} onClick={() => shift(1)}>
          <ChevronRight size={18} />
        </Button>
        <h1 className="mr-auto flex items-center text-xl font-semibold tracking-tight">
          <span className="max-2xl:hidden">{periodTitle(view, anchor)}</span>
          {/* На нешироких окнах мини-календарь прячется под заголовок, чтобы сетка была шире */}
          <Popover
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            trigger={
              <Button variant="ghost" className="-ml-2 gap-1 px-2 text-xl font-semibold tracking-tight 2xl:hidden">
                {periodTitle(view, anchor)}
                <ChevronDown size={16} className="text-muted-foreground" />
              </Button>
            }
          >
            <MiniCalendar
              anchor={anchor}
              marked={marked}
              onPick={(date) => {
                go(date);
                setPickerOpen(false);
              }}
            />
          </Popover>
        </h1>
        <Segmented
          ariaLabel={ru.calendar.viewsLabel}
          value={view}
          onChange={(next) => {
            setCalendarView(next);
            patchParams({ view: next });
          }}
          options={CALENDAR_VIEWS}
        />
        <input
          ref={fileInput}
          type="file"
          accept="text/calendar,.ics"
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          onChange={(event) => void onImportFile(event.target.files?.[0])}
        />
        <Button variant="ghost" onClick={() => fileInput.current?.click()} title={ru.calendar.importHint}>
          <Upload size={16} />
          {ru.calendar.importIcs}
        </Button>
        <a href="/api/calendar/export.ics" download="secretary.ics" className={buttonVariants({ variant: 'ghost' })}>
          <Download size={16} />
          {ru.calendar.exportIcs}
        </a>
        <Button onClick={() => setDialog({ open: true, event: null })}>
          <Plus size={16} />
          {ru.calendar.newEvent}
        </Button>
      </div>

      <div className="grid items-start gap-4 2xl:grid-cols-[236px_minmax(0,1fr)]">
        <aside className="hidden 2xl:block">
          <MiniCalendar anchor={anchor} marked={marked} onPick={go} />
        </aside>

        <div className="min-w-0">
          {events.isPending || tasks.isPending ? (
            <Spinner className="m-8" />
          ) : events.isError || tasks.isError ? (
            <ErrorState
              message={ru.common.loadingError}
              detail={errorMessage(events.error ?? tasks.error)}
              onRetry={() => {
                void events.refetch();
                void tasks.refetch();
              }}
            />
          ) : (
            <>
              {view === 'month' && (
                <MonthView
                  {...gridProps}
                  onCreateDay={(date) => createFromSlot({ start: atMinutes(date, 9 * 60), end: atMinutes(date, 10 * 60), allDay: false })}
                />
              )}
              {view === 'agenda' && <AgendaView {...gridProps} />}
              {isGrid && (
                <TimeGrid
                  {...gridProps}
                  blocks={blocks}
                  onCreate={createFromSlot}
                  onMove={(event, start, end) => patchEvent(event, { startAt: start.toISOString(), endAt: end.toISOString(), allDay: false })}
                  onMoveAllDay={(event, day) => {
                    const start = event.allDay ? noon(event.startAt) : new Date(event.startAt);
                    const delta = daysBetween(event.allDay ? start : noon(toLocalDate(start)), day);
                    patchEvent(
                      event,
                      event.allDay
                        ? { startAt: toLocalDate(shiftDays(start, delta)), endAt: toLocalDate(shiftDays(noon(event.endAt), delta)), allDay: true }
                        : { startAt: addDays(start, delta).toISOString(), endAt: addDays(new Date(event.endAt), delta).toISOString() },
                    );
                  }}
                  onResize={(event, end) => patchEvent(event, { endAt: end.toISOString() })}
                  onMoveTask={(task, start, end) =>
                    patchTask(task, { scheduledStart: start.toISOString(), scheduledEnd: end.toISOString() })
                  }
                  onMoveDue={(task, day) => patchTask(task, { dueDate: toLocalDate(day) })}
                  onResizeTask={(task, end) => patchTask(task, { scheduledEnd: end.toISOString() })}
                />
              )}
            </>
          )}
          {isGrid && <p className="mt-2 text-xs text-muted-foreground">{ru.calendar.chooseSlot}</p>}
        </div>
      </div>

      <EventDialog
        key={dialog.open || fromUrl ? 'new' : 'closed'}
        open={dialog.open || fromUrl}
        onOpenChange={onEventDialogChange}
        event={dialog.event}
        defaults={dialog.slot ?? urlSlot}
      />
      <TaskDialog
        open={taskDialog.open}
        onOpenChange={(open) => setTaskDialog({ open, task: null })}
        task={taskDialog.task}
      />
    </>
  );
}
