import type { ReactNode } from 'react';
import { MapPin, Repeat, Users, Video } from 'lucide-react';
import { describeRRule } from '@shared/recurrence';
import type { EventItem } from '@shared/types';
import { eventTimeLabel } from '@/lib/events';
import { cn } from '@/lib/cn';

interface EventRowProps {
  event: EventItem;
  /** Цветная полоса слева — цвет проекта */
  color: string;
  onOpen: (event: EventItem) => void;
  /** Кнопка справа (например, «Присоединиться») */
  trailing?: ReactNode;
  className?: string;
}

/** Одна строка события или встречи в списках. */
export function EventRow({ event, color, onOpen, trailing, className }: EventRowProps) {
  const closed = event.status === 'done' || event.status === 'cancelled';

  return (
    <div className={cn('group flex items-center gap-3 rounded-lg pr-2 transition-colors hover:bg-muted/60', className)}>
      <span aria-hidden="true" className="h-9 w-1 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <button
        type="button"
        onClick={() => onOpen(event)}
        className="min-w-0 flex-1 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-1.5">
          {event.kind === 'meeting' && <Users size={14} className="shrink-0 text-muted-foreground" />}
          <span className={cn('truncate text-sm font-medium', closed && 'text-muted-foreground line-through')}>{event.title}</span>
          {event.rrule && (
            <Repeat size={12} className="shrink-0 text-muted-foreground" aria-label={describeRRule(event.rrule)} />
          )}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span>{eventTimeLabel(event)}</span>
          {event.location && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin size={12} className="shrink-0" />
              <span className="truncate">{event.location}</span>
            </span>
          )}
          {event.videoUrl && (
            <span className="inline-flex items-center gap-1">
              <Video size={12} />
            </span>
          )}
        </span>
      </button>
      {trailing}
    </div>
  );
}
