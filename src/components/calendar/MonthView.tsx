import { Plus } from 'lucide-react';
import { WEEKDAYS_SHORT } from '@shared/constants';
import { toLocalDate } from '@shared/recurrence';
import type { EventItem, Task, WeatherData } from '@shared/types';
import { TaskCheckbox } from '@/components/tasks/TaskBits';
import { DayWeather } from '@/components/weather/WeatherIcon';
import { coversDay, isGridEvent, moreLabel } from '@/lib/calendar';
import { toLocalTime, weekdayIndex } from '@/lib/dates';
import { byStart } from '@/lib/events';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';

const MAX_CELL_ITEMS = 4;

interface MonthViewProps {
  /** Шесть недель по семь дней */
  days: Date[];
  events: EventItem[];
  /** Задачи с тайм-блоком — строки со временем */
  blocks: Task[];
  /** Задачи со сроком — строки с чекбоксом */
  due: Task[];
  weather: WeatherData | undefined;
  colorOf: (item: Pick<EventItem, 'kind' | 'projectId'>) => string;
  onOpenEvent: (event: EventItem) => void;
  onOpenTask: (task: Task) => void;
  /** Щелчок по пустому месту дня */
  onCreateDay: (date: Date) => void;
  onDayClick: (date: Date) => void;
}

type CellItem =
  | { key: string; kind: 'all-day'; event: EventItem; color: string }
  | { key: string; kind: 'due'; task: Task }
  | { key: string; kind: 'task-block'; task: Task; color: string }
  | { key: string; kind: 'timed'; event: EventItem; color: string };

/** Вид «Месяц»: шесть недель; в каждой ячейке события, задачи со сроком и тайм-блоком и погода. */
export function MonthView({ days, events, blocks, due, weather, colorOf, onOpenEvent, onOpenTask, onCreateDay, onDayClick }: MonthViewProps) {
  const todayDate = toLocalDate(new Date());
  const shownMonth = days[Math.floor(days.length / 2)]?.getMonth();
  const eventColor = (event: EventItem) => colorOf(event);

  const itemsOf = (key: string): CellItem[] => [
    ...events.filter((event) => !isGridEvent(event) && coversDay(event, key)).map((event): CellItem => ({ key: `a-${event.recurrenceId ?? event.id}`, kind: 'all-day', event, color: eventColor(event) })),
    ...due.filter((task) => task.dueDate === key).map((task): CellItem => ({ key: `t-${task.id}`, kind: 'due', task })),
    ...blocks
      .filter((task) => task.scheduledStart && toLocalDate(new Date(task.scheduledStart)) === key && task.dueDate !== key)
      .sort((a, b) => a.scheduledStart!.localeCompare(b.scheduledStart!))
      .map((task): CellItem => ({ key: `tb-${task.id}`, kind: 'task-block', task, color: colorOf({ kind: 'event', projectId: task.projectId }) })),
    ...events
      .filter((event) => isGridEvent(event) && toLocalDate(new Date(event.startAt)) === key)
      .sort(byStart)
      .map((event): CellItem => ({ key: `e-${event.recurrenceId ?? event.id}`, kind: 'timed', event, color: eventColor(event) })),
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      <div className="grid grid-cols-7 border-b border-border bg-surface/60 text-center text-xs uppercase tracking-wide text-muted-foreground">
        {WEEKDAYS_SHORT.map((label) => (
          <div key={label} className="px-1 py-1.5">
            {label}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((date) => {
          const key = toLocalDate(date);
          const inMonth = date.getMonth() === shownMonth;
          const isToday = key === todayDate;
          const items = itemsOf(key);
          return (
            <div
              key={key}
              role="gridcell"
              aria-label={key}
              onClick={() => onCreateDay(date)}
              className={cn(
                'group relative flex min-h-[7.25rem] flex-col border-b border-r border-border p-1.5 transition-colors hover:bg-muted/40',
                !inMonth && 'bg-surface/40',
              )}
            >
              <div className="mb-1 flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDayClick(date);
                  }}
                  aria-label={ru.calendar.goToDay}
                  className={cn(
                    'rounded-full px-1.5 text-xs font-medium leading-5 hover:bg-muted',
                    !inMonth && 'text-muted-foreground/60',
                    isToday && 'bg-primary font-semibold text-primary-foreground hover:bg-primary-hover',
                  )}
                >
                  {inMonth ? date.getDate() : `${WEEKDAYS_SHORT[weekdayIndex(date)].toLowerCase()} ${date.getDate()}`}
                </button>
                <DayWeather weather={weather} date={date} />
              </div>

              <div className="min-h-0 flex-1 space-y-0.5">
                {items.slice(0, MAX_CELL_ITEMS).map((item) => {
                  if (item.kind === 'due') {
                    return (
                      <div
                        key={item.key}
                        className="flex items-center gap-1 rounded px-1 py-px text-xs hover:bg-muted"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <TaskCheckbox task={item.task} size={13} />
                        <button
                          type="button"
                          onClick={() => onOpenTask(item.task)}
                          className={cn('truncate text-left', item.task.status === 'done' && 'text-muted-foreground line-through')}
                        >
                          {item.task.title}
                        </button>
                      </div>
                    );
                  }
                  if (item.kind === 'task-block') {
                    return (
                      <div
                        key={item.key}
                        className="flex items-center gap-1 rounded px-1 py-px text-xs hover:bg-muted"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <TaskCheckbox task={item.task} size={13} />
                        <button
                          type="button"
                          onClick={() => onOpenTask(item.task)}
                          className="flex min-w-0 items-center gap-1 text-left"
                        >
                          <span className="shrink-0 text-muted-foreground">
                            {toLocalTime(new Date(item.task.scheduledStart!))}
                          </span>
                          <span className={cn('truncate', item.task.status === 'done' && 'text-muted-foreground line-through')}>
                            {item.task.title}
                          </span>
                        </button>
                      </div>
                    );
                  }
                  const timed = item.kind === 'timed';
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenEvent(item.event);
                      }}
                      title={item.event.title}
                      className={cn(
                        'flex w-full items-center gap-1 truncate rounded px-1 py-px text-left text-xs font-medium',
                        timed ? 'text-foreground hover:bg-muted' : 'text-foreground hover:brightness-95',
                      )}
                      style={timed ? undefined : { backgroundColor: `${item.color}33`, borderLeft: `2px solid ${item.color}` }}
                    >
                      {timed && (
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} aria-hidden="true" />
                      )}
                      {timed && <span className="shrink-0 text-muted-foreground">{toLocalTime(new Date(item.event.startAt))}</span>}
                      <span className="truncate">{item.event.title}</span>
                    </button>
                  );
                })}
              </div>

              {items.length > MAX_CELL_ITEMS && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDayClick(date);
                  }}
                  className="mt-0.5 w-full rounded px-1 text-left text-xs text-muted-foreground hover:bg-muted"
                >
                  {moreLabel(items.length - MAX_CELL_ITEMS)}
                </button>
              )}

              <button
                type="button"
                aria-label={ru.calendar.addHere}
                onClick={(event) => {
                  event.stopPropagation();
                  onCreateDay(date);
                }}
                className="invisible absolute mt-0.5 self-end rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground group-hover:visible"
              >
                <Plus size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
