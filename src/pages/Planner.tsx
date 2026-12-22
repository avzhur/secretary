import { useState } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, CalendarDays, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { WEEKDAYS_SHORT } from '@shared/constants';
import { toLocalDate } from '@shared/recurrence';
import { formatMinutes } from '@shared/utils';
import type { DateString, PlannedBlock } from '@shared/types';
import { WeekNav } from '@/components/common/WeekNav';
import { BackLink } from '@/components/layout/BackLink';
import { PageHeader } from '@/components/layout/PageHeader';
import { ConfirmDialog } from '@/components/ui/overlays';
import { Badge, Button, EmptyState, ErrorState, Spinner } from '@/components/ui/primitives';
import { buttonVariants } from '@/components/ui/variants';
import { formatDayMonth, formatTime, noon, shiftDays, weekOf, weekdayIndex } from '@/lib/dates';
import { errorMessage } from '@/lib/notify';
import { ru, formatTemplate } from '@/i18n/ru';
import { useApplyPlanner, usePlanner } from '@/lib/queries';
import { cn } from '@/lib/cn';

function dayTitle(date: DateString): string {
  return `${WEEKDAYS_SHORT[weekdayIndex(noon(date))]}, ${formatDayMonth(noon(date))}`;
}

function groupByDay(blocks: PlannedBlock[]): Array<{ date: DateString; blocks: PlannedBlock[] }> {
  const groups = new Map<DateString, PlannedBlock[]>();
  for (const block of blocks) {
    const date = toLocalDate(new Date(block.start));
    const list = groups.get(date);
    if (list) list.push(block);
    else groups.set(date, [block]);
  }
  return [...groups.entries()].map(([date, items]) => ({
    date,
    blocks: [...items].sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()),
  }));
}

/** «Расписание недели»: предпросмотр авторасписания, применение и не поместившиеся задачи. */
export function PlannerPage() {
  const [weekStart, setWeekStart] = useState<DateString>(() => toLocalDate(weekOf(new Date())[0]));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const to = toLocalDate(shiftDays(noon(weekStart), 6));
  const plan = usePlanner(weekStart, to);
  const apply = useApplyPlanner();

  const placed = plan.data?.placed ?? [];
  const unplaced = plan.data?.unplaced ?? [];

  const applyNow = () => {
    apply.mutate(
      placed.map(({ taskId, start, end }) => ({ taskId, start, end })),
      {
        onSuccess: (result) => {
          toast.success(formatTemplate(ru.planner.applied, { count: result.applied }));
          setConfirmOpen(false);
        },
      },
    );
  };

  return (
    <>
      <BackLink />
      <PageHeader
        title={ru.planner.title}
        subtitle={ru.planner.subtitle}
        actions={
          <>
            <Link to={`/review?week=${weekStart}`} className={buttonVariants({ variant: 'outline' })}>
              {ru.planner.reviewLink}
            </Link>
            <Button onClick={() => setConfirmOpen(true)} disabled={placed.length === 0 || apply.isPending}>
              {apply.isPending && <Spinner />}
              {ru.planner.apply}
            </Button>
          </>
        }
      />

      <div className="mb-4">
        <WeekNav
          weekStart={weekStart}
          onChange={setWeekStart}
          previousLabel={ru.planner.previous}
          nextLabel={ru.planner.next}
          thisWeekLabel={ru.planner.thisWeek}
        />
      </div>

      {plan.isPending ? (
        <Spinner className="m-8" />
      ) : plan.isError ? (
        <ErrorState
          message={ru.common.loadingError}
          detail={errorMessage(plan.error)}
          onRetry={() => void plan.refetch()}
        />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0 space-y-5">
            {placed.length === 0 && unplaced.length === 0 ? (
              <EmptyState icon={<CalendarDays />} title={ru.planner.empty} hint={ru.planner.emptyHint} />
            ) : (
              <>
                {placed.length > 0 && (
                  <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
                    <h2 className="text-base font-semibold">{`${ru.planner.placedTitle} · ${placed.length}`}</h2>
                    <div className="mt-4 space-y-4">
                      {groupByDay(placed).map((group) => (
                        <div key={group.date}>
                          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {dayTitle(group.date)}
                          </h3>
                          <ul className="mt-1.5 space-y-1.5">
                            {group.blocks.map((block) => (
                              <li
                                key={block.taskId}
                                className="flex items-start gap-3 rounded-lg border border-border bg-background/60 px-3 py-2"
                              >
                                <span className="mt-0.5 shrink-0 text-xs font-medium tabular-nums text-primary">
                                  {`${formatTime(block.start)}–${formatTime(block.end)}`}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium">{block.title}</p>
                                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                                    <span>
                                      {formatTemplate(ru.planner.estimate, {
                                        minutes: formatMinutes(block.estimateMinutes ?? 0),
                                      })}
                                    </span>
                                    <span>
                                      {block.dueDate
                                        ? formatTemplate(ru.planner.due, {
                                            date: formatDayMonth(noon(block.dueDate)),
                                          })
                                        : ru.planner.noDue}
                                    </span>
                                  </p>
                                </div>
                                <Link
                                  to={`/tasks?open=${block.taskId}`}
                                  className="shrink-0 text-xs font-medium text-primary hover:underline"
                                >
                                  {ru.common.open}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {unplaced.length > 0 ? (
                  <section className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 sm:p-5">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-amber-700 dark:text-amber-400">
                      <AlertTriangle size={16} />
                      {`${ru.planner.unplacedTitle} · ${unplaced.length}`}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">{ru.planner.unplacedHint}</p>
                    <ul className="mt-3 space-y-2">
                      {unplaced.map((item) => (
                        <li
                          key={item.taskId}
                          className="rounded-lg border border-amber-500/30 bg-background/60 px-3 py-2"
                        >
                          <Link
                            to={`/tasks?open=${item.taskId}`}
                            className="truncate text-sm font-medium hover:underline"
                          >
                            {item.title}
                          </Link>
                          <p className="mt-0.5 text-xs text-muted-foreground">{item.reason}</p>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : placed.length > 0 ? (
                  <p className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 size={16} className="shrink-0" />
                    {ru.planner.allPlaced}
                  </p>
                ) : null}
              </>
            )}
          </div>

          <aside>
            <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
              <h2 className="text-base font-semibold">{ru.planner.daysTitle}</h2>
              <ul className="mt-3 space-y-2">
                {(plan.data?.days ?? []).map((day) => (
                  <li key={day.date} className="flex items-center justify-between gap-2 text-sm">
                    <span className={cn(day.dayOff ? 'text-muted-foreground' : 'text-foreground')}>
                      {dayTitle(day.date)}
                    </span>
                    {day.dayOff ? (
                      <Badge>{ru.planner.dayOff}</Badge>
                    ) : (
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {formatTemplate(ru.planner.free, { minutes: formatMinutes(day.freeMinutes) })}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!apply.isPending) setConfirmOpen(open);
        }}
        title={ru.planner.applyConfirm}
        hint={formatTemplate(ru.planner.applyHint, { count: placed.length })}
        confirmLabel={ru.planner.apply}
        pending={apply.isPending}
        onConfirm={applyNow}
      />
    </>
  );
}
