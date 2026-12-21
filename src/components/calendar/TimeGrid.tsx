import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { WEEKDAYS_LONG, WEEKDAYS_SHORT } from '@shared/constants';
import { toLocalDate } from '@shared/recurrence';
import type { EventItem, Task, WeatherData } from '@shared/types';
import { TaskCheckbox } from '@/components/tasks/TaskBits';
import { DayWeather } from '@/components/weather/WeatherIcon';
import { addMinutes, atMinutes, coversDay, isGridEvent, layoutLanes, minutesOfDay, moreLabel, snap, STEP_MINUTES } from '@/lib/calendar';
import { toLocalTime, weekdayIndex } from '@/lib/dates';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';

const GUTTER = 72;
const DAY_MINUTES = 24 * 60;
const MAX_ROW_ITEMS = 3;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

interface Block {
  key: string;
  kind: 'event' | 'task';
  event?: EventItem;
  task?: Task;
  /** Номер дня в сетке и минуты от полуночи */
  day: number;
  start: number;
  end: number;
  title: string;
  color: string;
}

/** Блок после раскладки: дорожка и число дорожек в группе пересечений */
type PlacedBlock = Block & { lane: number; lanes: number };

interface DragState {
  key: string;
  block: PlacedBlock | null;
  start: Date;
  end: Date;
  /** Выделение пустого интервала */
  selecting?: boolean;
  /** Перетаскивание в строке «весь день»: день, над которым держат */
  rowTarget?: { day: number; title: string; color: string };
}

interface Slot {
  start: Date;
  end: Date;
  allDay: boolean;
}

export interface TimeGridProps {
  days: Date[];
  events: EventItem[];
  /** Задачи с тайм-блоком — полупрозрачные блоки */
  blocks: Task[];
  /** Задачи со сроком — строки с чекбоксом */
  due: Task[];
  weather: WeatherData | undefined;
  colorOf: (item: Pick<EventItem, 'kind' | 'projectId'>) => string;
  onOpenEvent: (event: EventItem) => void;
  onOpenTask: (task: Task) => void;
  onCreate: (slot: Slot) => void;
  onMove: (event: EventItem, start: Date, end: Date) => void;
  onMoveAllDay: (event: EventItem, day: Date) => void;
  onResize: (event: EventItem, end: Date) => void;
  onMoveTask: (task: Task, start: Date, end: Date) => void;
  onMoveDue: (task: Task, day: Date) => void;
  onResizeTask: (task: Task, end: Date) => void;
  onDayClick: (date: Date) => void;
}

type RowItem = { kind: 'event'; event: EventItem; color: string } | { kind: 'task'; task: Task };

/** Сетка времени для недели, двух недель и дня: блоки можно перетаскивать и растягивать, пустое место выделяется. */
export function TimeGrid(props: TimeGridProps) {
  const { days, events, blocks, due, weather, colorOf } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [now, setNow] = useState(() => new Date());

  const dayKeys = days.map(toLocalDate);
  const dayIndexOf = new Map(dayKeys.map((key, index) => [key, index] as const));
  const gridKey = `${days.length}:${dayKeys[0]}`;
  const todayKey = toLocalDate(now);

  // Линия текущего времени двигается раз в минуту
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // При смене периода показываем утро, а не ночь
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 8 * 60;
  }, [gridKey]);

  const timed: Block[] = [];
  for (const event of events) {
    if (!isGridEvent(event)) continue;
    const start = new Date(event.startAt);
    const end = new Date(event.endAt);
    const day = dayIndexOf.get(toLocalDate(start));
    if (day === undefined) continue;
    const from = minutesOfDay(start);
    // Окончание в полночь следующего дня упирается в низ колонки
    const to = toLocalDate(end) === toLocalDate(start) ? Math.max(from + STEP_MINUTES, minutesOfDay(end)) : DAY_MINUTES;
    timed.push({ key: `e-${event.recurrenceId ?? event.id}`, kind: 'event', event, day, start: from, end: to, title: event.title, color: colorOf(event) });
  }
  for (const task of blocks) {
    if (!task.scheduledStart || !task.scheduledEnd) continue;
    const start = new Date(task.scheduledStart);
    const day = dayIndexOf.get(toLocalDate(start));
    if (day === undefined) continue;
    const from = minutesOfDay(start);
    timed.push({
      key: `t-${task.id}`,
      kind: 'task',
      task,
      day,
      start: from,
      end: toLocalDate(new Date(task.scheduledEnd)) === toLocalDate(start) ? Math.max(from + STEP_MINUTES, minutesOfDay(new Date(task.scheduledEnd))) : DAY_MINUTES,
      title: task.title,
      color: colorOf({ kind: 'event', projectId: task.projectId }),
    });
  }

  const lanes = days.map((_date, day) => {
    const items = timed.filter((block) => block.day === day);
    const layout = layoutLanes(items);
    return items.map((block, index) => ({ ...block, ...layout[index] }));
  });

  const rowItems: RowItem[][] = days.map((_date, day) => [
    ...events.filter((event) => !isGridEvent(event) && coversDay(event, dayKeys[day])).map((event): RowItem => ({ kind: 'event', event, color: colorOf(event) })),
    ...due.filter((task) => task.dueDate === dayKeys[day]).map((task): RowItem => ({ kind: 'task', task })),
  ]);

  /** Положение указателя в координатах сетки: номер дня и минуты от полуночи. */
  const pointOf = (clientX: number, clientY: number) => {
    const body = bodyRef.current;
    if (!body) return null;
    const rect = body.getBoundingClientRect();
    const column = (rect.width - GUTTER) / days.length;
    const x = clientX - rect.left - GUTTER;
    // Шкала времени слева остаётся нейтральной зоной
    if (x < 0 || x > column * days.length) return null;
    return { day: clamp(Math.floor(x / column), 0, days.length - 1), minutes: clamp(clientY - rect.top, 0, DAY_MINUTES) };
  };

  /** Ведёт указатель до отпускания. */
  const track = (onMove: (event: PointerEvent) => void, onUp: () => void) => {
    const move = (event: PointerEvent) => onMove(event);
    const up = () => {
      window.removeEventListener('pointermove', move);
      onUp();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  const open = (item: { event?: EventItem; task?: Task }) => {
    if (item.event) props.onOpenEvent(item.event);
    else if (item.task) props.onOpenTask(item.task);
  };

  const startBlockDrag = (block: PlacedBlock, mode: 'move' | 'resize') => (down: ReactPointerEvent) => {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    const anchor = pointOf(down.clientX, down.clientY);
    if (!anchor) return;
    const originStart = atMinutes(days[block.day], block.start);
    const originEnd = atMinutes(days[block.day], block.end);
    let last: { start: Date; end: Date } | null = null;

    track(
      (move) => {
        const point = pointOf(move.clientX, move.clientY);
        if (!point) return;
        const delta = snap(point.minutes - anchor.minutes) + (point.day - anchor.day) * DAY_MINUTES;
        if (delta === 0) {
          if (last) setDrag(null);
          last = null;
          return;
        }
        const start = mode === 'move' ? addMinutes(originStart, delta) : originStart;
        const stretched = addMinutes(originEnd, delta);
        // При растягивании блок не короче шага
        const end = mode === 'resize' && stretched.getTime() - originStart.getTime() < STEP_MINUTES * 60_000 ? addMinutes(originStart, STEP_MINUTES) : stretched;
        last = { start, end };
        setDrag({ key: block.key, block, start, end });
      },
      () => {
        setDrag(null);
        if (!last) {
          open(block);
          return;
        }
        if (block.event) {
          if (mode === 'move') props.onMove(block.event, last.start, last.end);
          else props.onResize(block.event, last.end);
        } else if (block.task) {
          if (mode === 'move') props.onMoveTask(block.task, last.start, last.end);
          else props.onResizeTask(block.task, last.end);
        }
      },
    );
  };

  const startSelect = (down: ReactPointerEvent) => {
    if (down.button !== 0) return;
    const target = down.target as HTMLElement;
    if (!target.closest('[data-grid-empty]')) return;
    const anchor = pointOf(down.clientX, down.clientY);
    if (!anchor) return;
    down.preventDefault();
    let last: { start: Date; end: Date } | null = null;

    track(
      (move) => {
        const point = pointOf(move.clientX, move.clientY);
        if (!point) return;
        const from = Math.min(snap(anchor.minutes, 'floor'), snap(point.minutes, 'floor'));
        const to = Math.max(snap(anchor.minutes, 'ceil'), snap(point.minutes, 'ceil'));
        last = { start: atMinutes(days[anchor.day], from), end: atMinutes(days[anchor.day], to) };
        setDrag({ key: 'select', block: null, start: last.start, end: last.end, selecting: true });
      },
      () => {
        setDrag(null);
        if (last && last.end.getTime() - last.start.getTime() >= STEP_MINUTES * 60_000) {
          props.onCreate({ start: last.start, end: last.end, allDay: false });
          return;
        }
        // Простой щелчок — событие на час, начиная с ближайшего получаса
        const start = atMinutes(days[anchor.day], snap(anchor.minutes, 'floor', 30));
        props.onCreate({ start, end: addMinutes(start, 60), allDay: false });
      },
    );
  };

  const startRowDrag = (item: RowItem, day: number) => (down: ReactPointerEvent) => {
    if (down.button !== 0) return;
    const row = rowRef.current;
    if (!row) return;
    down.preventDefault();
    const dayAt = (clientX: number) => {
      const rect = row.getBoundingClientRect();
      const column = (rect.width - GUTTER) / days.length;
      return clamp(Math.floor((clientX - rect.left - GUTTER) / column), 0, days.length - 1);
    };
    const title = item.kind === 'event' ? item.event.title : item.task.title;
    const color = item.kind === 'event' ? item.color : 'var(--primary)';
    let lastDay = day;

    track(
      (move) => {
        lastDay = dayAt(move.clientX);
        setDrag(
          lastDay === day
            ? null
            : { key: `row-${day}`, block: null, start: days[lastDay], end: days[lastDay], rowTarget: { day: lastDay, title, color } },
        );
      },
      () => {
        setDrag(null);
        if (lastDay === day) {
          open(item.kind === 'event' ? { event: item.event } : { task: item.task });
          return;
        }
        if (item.kind === 'event') props.onMoveAllDay(item.event, days[lastDay]);
        else props.onMoveDue(item.task, days[lastDay]);
      },
    );
  };

  const columnStyle = (day: number) => ({
    left: `calc(${GUTTER}px + (100% - ${GUTTER}px) * ${day / days.length})`,
    width: `calc((100% - ${GUTTER}px) / ${days.length})`,
  });
  const gridTemplate = { gridTemplateColumns: `${GUTTER}px repeat(${days.length}, minmax(0, 1fr))` };

  // Призрак перетаскиваемого блока — в том дне, куда он придётся
  const ghost = drag?.block && !drag.selecting ? { ...drag.block, ghostDay: dayIndexOf.get(toLocalDate(drag.start)) ?? -1 } : null;
  const ghostStart = ghost && drag ? minutesOfDay(drag.start) : 0;
  const ghostEnd = ghost && drag ? (toLocalDate(drag.end) === toLocalDate(drag.start) ? minutesOfDay(drag.end) : DAY_MINUTES) : 0;
  const selectionDay = drag?.selecting ? dayIndexOf.get(toLocalDate(drag.start)) ?? -1 : -1;

  return (
    <div
      className={cn('select-none overflow-hidden rounded-xl border border-border bg-background', days.length === 1 && 'mx-auto max-w-4xl')}
      onPointerDown={startSelect}
    >
      <div className="grid border-b border-border bg-surface/60" style={gridTemplate}>
        <div />
        {days.map((date, day) => (
          <div key={dayKeys[day]} className={cn('border-l border-border px-1.5 py-1.5 text-center', dayKeys[day] === todayKey && 'bg-accent/40')}>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">
              {days.length > 1 ? WEEKDAYS_SHORT[weekdayIndex(date)] : WEEKDAYS_LONG[weekdayIndex(date)].toLowerCase()}
            </div>
            <button
              type="button"
              onClick={() => props.onDayClick(date)}
              aria-label={ru.calendar.goToDay}
              className={cn(
                'mx-auto mt-0.5 flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium hover:bg-muted',
                dayKeys[day] === todayKey && 'bg-primary text-primary-foreground hover:bg-primary-hover',
              )}
            >
              {date.getDate()}
            </button>
            <DayWeather weather={weather} date={date} detailed={days.length <= 1} />
          </div>
        ))}
      </div>

      <div ref={rowRef} className="grid border-b border-border" style={gridTemplate}>
        <div className="flex items-center px-2 text-xs text-muted-foreground">{ru.common.allDay}</div>
        {days.map((date, day) => {
          const items = rowItems[day];
          return (
            <div
              key={dayKeys[day]}
              className={cn('min-h-9 space-y-0.5 border-l border-border p-1', drag?.rowTarget?.day === day && 'bg-accent/50')}
            >
              {items.slice(0, MAX_ROW_ITEMS).map((item) =>
                item.kind === 'event' ? (
                  <div
                    key={item.event.recurrenceId ?? item.event.id}
                    onPointerDown={startRowDrag(item, day)}
                    className="flex cursor-grab items-center gap-1 rounded px-1 py-0.5 text-xs font-medium active:cursor-grabbing"
                    style={{ backgroundColor: `${item.color}26`, color: item.color }}
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className="truncate">{item.event.title}</span>
                  </div>
                ) : (
                  <div
                    key={item.task.id}
                    className="flex items-center gap-1 rounded px-0.5 py-0.5 text-xs hover:bg-muted"
                    onPointerDown={startRowDrag(item, day)}
                  >
                    <span onPointerDown={(event) => event.stopPropagation()}>
                      <TaskCheckbox task={item.task} size={14} />
                    </span>
                    <span className={cn('truncate', item.task.status === 'done' && 'text-muted-foreground line-through')}>
                      {item.task.title}
                    </span>
                  </div>
                ),
              )}
              {items.length > MAX_ROW_ITEMS && (
                <button
                  type="button"
                  onClick={() => props.onDayClick(date)}
                  className="w-full rounded px-1 text-left text-xs text-muted-foreground hover:bg-muted"
                >
                  {moreLabel(items.length - MAX_ROW_ITEMS)}
                </button>
              )}
              {drag?.rowTarget?.day === day && (
                <div className="truncate rounded px-1 py-0.5 text-xs font-medium opacity-60" style={{ backgroundColor: drag.rowTarget.color }}>
                  {drag.rowTarget.title}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div ref={scrollRef} className="relative h-[calc(100vh-21rem)] min-h-80 overflow-y-auto">
        <div ref={bodyRef} className="relative" style={{ height: DAY_MINUTES }}>
          {Array.from({ length: 24 }, (_, hour) => (
            <div key={hour} className="pointer-events-none absolute right-0 left-0" style={{ top: hour * 60 }}>
              <span className="absolute top-0 left-0 pt-0.5 pr-2 text-right text-[11px] text-muted-foreground" style={{ width: GUTTER - 4 }}>
                {`${String(hour).padStart(2, '0')}:00`}
              </span>
            </div>
          ))}

          {days.map((date, day) => (
            <div
              key={dayKeys[day]}
              data-grid-empty
              className={cn('absolute top-0 bottom-0 border-l border-border', dayKeys[day] === todayKey && 'bg-primary/[0.04]')}
              style={{
                ...columnStyle(day),
                backgroundImage: 'repeating-linear-gradient(to bottom, var(--border) 0 1px, transparent 1px 60px)',
                backgroundPosition: '0 -1px',
              }}
            />
          ))}

          {days.map((_date, day) => (
            <div
              key={dayKeys[day]}
              data-grid-empty
              className="absolute top-0 bottom-0"
              style={columnStyle(day)}
            >
              {lanes[day].map((block) =>
                drag?.key === block.key ? null : (
                  <BlockView key={block.key} block={block} onPointerDown={startBlockDrag(block, 'move')} onResizeStart={startBlockDrag(block, 'resize')} />
                ),
              )}
              {ghost && ghost.ghostDay === day && drag && (
                <BlockView block={{ ...ghost, start: ghostStart, end: ghostEnd }} ghost />
              )}
              {drag?.selecting && selectionDay === day && (
                <div
                  className="pointer-events-none absolute inset-x-0.5 z-10 rounded border border-primary/50 bg-primary/15"
                  style={{ top: minutesOfDay(drag.start), height: Math.max(8, minutesOfDay(drag.end) - minutesOfDay(drag.start)) }}
                >
                  <span className="absolute left-1 top-0.5 text-[11px] text-primary">
                    {toLocalTime(drag.start)}–{toLocalTime(drag.end)}
                  </span>
                </div>
              )}
              {dayKeys[day] === todayKey && (
                <div className="pointer-events-none absolute right-0 left-0 z-10 h-0.5 bg-red-500" style={{ top: minutesOfDay(now) }}>
                  <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-red-500" />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface BlockViewProps {
  block: PlacedBlock;
  ghost?: boolean;
  onPointerDown?: (event: ReactPointerEvent) => void;
  onResizeStart?: (event: ReactPointerEvent) => void;
}

const clockLabel = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function BlockView({ block, ghost = false, onPointerDown, onResizeStart }: BlockViewProps) {
  const task = block.kind === 'task' ? block.task : undefined;
  const event = block.kind === 'event' ? block.event : undefined;
  const detail = event?.description || task?.description;
  const clockText = `${clockLabel(block.start)}–${clockLabel(block.end)}`;
  // В коротком блоке помещается только название
  const roomy = block.end - block.start >= 45;

  return (
    <div
      onPointerDown={onPointerDown}
      style={{
        top: block.start,
        height: Math.max(20, block.end - block.start),
        left: `calc(${(block.lane / block.lanes) * 100}% + 2px)`,
        width: `calc(${100 / block.lanes}% - 4px)`,
        backgroundColor: block.kind === 'task' ? 'rgb(99 102 241 / 0.13)' : `${block.color}26`,
        borderLeft: `3px solid ${block.color}`,
      }}
      title={ghost ? undefined : [roomy ? null : clockText, detail].filter(Boolean).join('\n') || undefined}
      className={cn(
        'absolute overflow-hidden rounded-md px-1 py-0.5 text-xs',
        block.kind === 'task' && 'border border-dashed',
        ghost ? 'z-20 ring-2 ring-primary/50' : 'touch-none cursor-grab active:cursor-grabbing',
      )}
    >
      <div className="truncate font-medium text-foreground">{block.title}</div>
      {roomy && <div className="truncate text-muted-foreground">{clockText}</div>}
      {!ghost && (
        <div aria-hidden="true" onPointerDown={onResizeStart} className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" />
      )}
    </div>
  );
}
