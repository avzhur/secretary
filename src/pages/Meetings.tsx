import { useState } from 'react';
import { Plus, Users } from 'lucide-react';
import type { EventItem } from '@shared/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { MeetingCard } from '@/components/meetings/MeetingCard';
import { EventDialog } from '@/components/events/EventDialog';
import { Button, EmptyState, ErrorState, Spinner } from '@/components/ui/primitives';
import { byStart, eventColor, eventEnd, eventTimeLabel, inSeries, occurrenceOf } from '@/lib/events';
import { errorMessage } from '@/lib/notify';
import { useMeetings, useProjectLookup, useUpdateEvent } from '@/lib/queries';
import { ru } from '@/i18n/ru';

/** Встречи: предстоящие — карточками, прошедшие — компактным списком. */
export function MeetingsPage() {
  const meetings = useMeetings(14);
  const lookup = useProjectLookup();
  const update = useUpdateEvent();
  const [dialog, setDialog] = useState<{ open: boolean; event: EventItem | null }>({ open: false, event: null });

  const now = new Date();
  const all = meetings.data ?? [];
  const isUpcoming = (event: EventItem) => event.status === 'planned' && eventEnd(event) > now;
  const upcoming = all.filter(isUpcoming).sort(byStart);
  const past = all.filter((event) => !isUpcoming(event)).sort((a, b) => byStart(b, a));

  // У повтора серии отмечается только этот повтор
  const markDone = (event: EventItem) => {
    const occurrence = occurrenceOf(event);
    update.mutate(
      inSeries(event)
        ? { id: occurrence.id, patch: { status: 'done', scope: 'one', occurrenceStart: occurrence.occurrenceStart } }
        : { id: event.id, patch: { status: 'done' } },
    );
  };

  return (
    <>
      <PageHeader
        title={ru.meetings.title}
        subtitle={ru.meetings.subtitle}
        actions={
          <Button onClick={() => setDialog({ open: true, event: null })}>
            <Plus size={16} />
            {ru.meetings.newMeeting}
          </Button>
        }
      />

      {meetings.isPending ? (
        <Spinner className="m-8" />
      ) : meetings.isError ? (
        <ErrorState message={ru.common.loadingError} detail={errorMessage(meetings.error)} onRetry={() => void meetings.refetch()} />
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section aria-label={ru.meetings.upcoming}>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{ru.meetings.upcoming}</h2>
            {upcoming.length === 0 ? (
              <EmptyState icon={<Users />} title={ru.meetings.emptyUpcoming} hint={ru.meetings.emptyUpcomingHint} />
            ) : (
              <div className="space-y-3">
                {upcoming.map((event) => (
                  <MeetingCard
                    key={event.recurrenceId ?? event.id}
                    event={event}
                    color={eventColor(event, lookup)}
                    onOpen={(opened) => setDialog({ open: true, event: opened })}
                    onMarkDone={markDone}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-label={ru.meetings.past}>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{ru.meetings.past}</h2>
            {past.length === 0 ? (
              <p className="text-sm text-muted-foreground">{ru.meetings.emptyPast}</p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface/40">
                {past.map((event) => (
                  <li key={event.recurrenceId ?? event.id}>
                    <button
                      type="button"
                      onClick={() => setDialog({ open: true, event })}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <span aria-hidden="true" className="h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: eventColor(event, lookup) }} />
                      <span className="min-w-0 flex-1">
                        <span className={event.status === 'done' ? 'block truncate text-sm text-muted-foreground line-through' : 'block truncate text-sm font-medium'}>
                          {event.title}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {eventTimeLabel(event)}
                          {event.location ? ` · ${event.location}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <EventDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog({ open, event: null })}
        event={dialog.event}
        defaults={{ kind: 'meeting' }}
      />
    </>
  );
}
