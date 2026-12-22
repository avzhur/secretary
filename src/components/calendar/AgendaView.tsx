import type { EventItem, Task, WeatherData } from '@shared/types';
import { EventRow } from '@/components/events/EventRow';
import { TaskCheckbox } from '@/components/tasks/TaskBits';
import { DayWeather } from '@/components/weather/WeatherIcon';
import { agendaDayLabel, coversDay } from '@/lib/calendar';
import { toLocalDate, toLocalTime } from '@shared/recurrence';
import { byStart } from '@/lib/events';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';

interface AgendaViewProps {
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
  onDayClick: (date: Date) => void;
}

/** Вид «Повестка»: события, задачи со сроком и тайм-блоком по дням на две недели вперёд. */
export function AgendaView({ days, events, blocks, due, weather, colorOf, onOpenEvent, onOpenTask, onDayClick }: AgendaViewProps) {
  return (
    <div className="space-y-3">
      {days.map((date) => {
        const key = toLocalDate(date);
        const dayEvents = events.filter((event) => coversDay(event, key)).sort(byStart);
        const dayBlocks = blocks
          .filter((task) => task.scheduledStart && toLocalDate(new Date(task.scheduledStart)) === key && task.dueDate !== key)
          .sort((a, b) => a.scheduledStart!.localeCompare(b.scheduledStart!));
        const dayDue = due.filter((task) => task.dueDate === key);
        const empty = dayEvents.length === 0 && dayDue.length === 0 && dayBlocks.length === 0;

        return (
          <section key={key} aria-label={key} className={cn('rounded-xl border border-border p-3', empty ? 'bg-transparent' : 'bg-surface/40')}>
            <header className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => onDayClick(date)}
                className={cn('rounded text-left text-sm font-semibold outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring', empty && 'text-muted-foreground')}
              >
                {agendaDayLabel(date)}
              </button>
              <DayWeather weather={weather} date={date} detailed />
            </header>
            {empty ? (
              <p className="mt-1 text-xs text-muted-foreground">{ru.calendar.emptyDay}</p>
            ) : (
              <ul className="mt-1">
                {dayEvents.map((event) => (
                  <li key={event.recurrenceId ?? event.id}>
                    <EventRow event={event} color={colorOf(event)} onOpen={onOpenEvent} className="pr-0" />
                  </li>
                ))}
                {dayDue.map((task) => (
                  <li key={task.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60">
                    <TaskCheckbox task={task} size={16} />
                    <button
                      type="button"
                      onClick={() => onOpenTask(task)}
                      className={cn(
                        'truncate text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        task.status === 'done' && 'text-muted-foreground line-through',
                      )}
                    >
                      {task.title}
                    </button>
                  </li>
                ))}
                {dayBlocks.map((task) => (
                  <li key={`block-${task.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60">
                    <TaskCheckbox task={task} size={16} />
                    <button
                      type="button"
                      onClick={() => onOpenTask(task)}
                      className="flex min-w-0 items-center gap-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {toLocalTime(new Date(task.scheduledStart!))}
                      </span>
                      <span className={cn('truncate', task.status === 'done' && 'text-muted-foreground line-through')}>
                        {task.title}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
