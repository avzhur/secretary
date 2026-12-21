import { Check, MapPin, Video } from 'lucide-react';
import type { EventItem } from '@shared/types';
import { Badge, Button } from '@/components/ui/primitives';
import { eventEnd, eventStart, eventTimeLabel, startsInLabel } from '@/lib/events';
import { ru } from '@/i18n/ru';

interface MeetingCardProps {
  event: EventItem;
  /** Цвет проекта — полоса слева */
  color: string;
  onOpen: (event: EventItem) => void;
  onMarkDone: (event: EventItem) => void;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

/** Карточка встречи: время, «через 20 мин», место, ссылка, участники, действия. */
export function MeetingCard({ event, color, onOpen, onMarkDone }: MeetingCardProps) {
  const now = new Date();
  const happening = eventStart(event) <= now && now < eventEnd(event);
  const soon = event.status === 'planned' && !happening ? startsInLabel(eventStart(event).toISOString(), now) : null;
  const canJoin = Boolean(event.videoUrl) && event.status === 'planned';

  return (
    <article className="flex gap-3 rounded-xl border border-border bg-surface/60 p-3 transition-colors hover:bg-surface sm:p-4">
      <span aria-hidden="true" className="w-1 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{eventTimeLabel(event)}</span>
          {soon && <Badge tone="primary">{soon}</Badge>}
          {happening && event.status === 'planned' && <Badge tone="danger">{ru.meetings.happeningNow}</Badge>}
          {event.status === 'done' && <Badge>{ru.events.done}</Badge>}
        </div>
        <button
          type="button"
          onClick={() => onOpen(event)}
          className="mt-1 block w-full truncate rounded text-left text-base font-semibold outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
        >
          {event.title}
        </button>
        {(event.location || event.videoUrl) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {event.location && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin size={14} className="shrink-0" />
                <span className="truncate">{event.location}</span>
              </span>
            )}
            {event.videoUrl && (
              <span className="inline-flex items-center gap-1">
                <Video size={14} />
              </span>
            )}
          </div>
        )}
        {event.participants.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={ru.meetings.participants}>
            {event.participants.map((participant, index) => (
              <li
                key={`${participant.name}-${index}`}
                title={participant.role ? `${participant.name} — ${participant.role}` : participant.name}
                className="inline-flex h-6 items-center gap-1.5 rounded-full bg-muted pl-1 pr-2 text-xs text-muted-foreground"
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-background text-[9px] font-semibold text-foreground">
                  {initials(participant.name)}
                </span>
                <span className="max-w-32 truncate">{participant.name}</span>
              </li>
            ))}
          </ul>
        )}
        {canJoin || (event.status === 'planned' && eventEnd(event) < now) ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {canJoin && (
              <Button size="sm" onClick={() => window.open(event.videoUrl ?? '', '_blank', 'noopener,noreferrer')}>
                <Video size={14} />
                {ru.events.join}
              </Button>
            )}
            {event.status === 'planned' && eventEnd(event) < now && (
              <Button size="sm" variant="outline" onClick={() => onMarkDone(event)}>
                <Check size={14} />
                {ru.events.markDone}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </article>
  );
}
