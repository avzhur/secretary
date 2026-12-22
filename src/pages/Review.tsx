import { Link, useSearchParams } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertCircle, AlertTriangle, CalendarRange, CheckCircle2, ChevronRight } from 'lucide-react';
import { PROJECT_COLOR_HEX, WEEKDAYS_SHORT } from '@shared/constants';
import { toLocalDate } from '@shared/recurrence';
import { formatMinutes } from '@shared/utils';
import type { DateString } from '@shared/types';
import { WeekNav } from '@/components/common/WeekNav';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProjectDot } from '@/components/tasks/TaskBits';
import { Badge, ErrorState, Spinner } from '@/components/ui/primitives';
import { buttonVariants } from '@/components/ui/variants';
import { formatDayMonth, isDateOnly, noon, weekOf } from '@/lib/dates';
import { errorMessage } from '@/lib/notify';
import { backState } from '@/lib/navigation';
import { ru, formatTemplate } from '@/i18n/ru';
import { useReview } from '@/lib/queries';
import { cn } from '@/lib/cn';

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface/60 p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function habitPercent(checks: number, target: number): number {
  if (target <= 0) return 0;
  return Math.min(100, Math.round((checks / target) * 100));
}

/** «Обзор недели»: итоги, график по дням, проекты, чек-лист и планы без следующего шага. */
export function ReviewPage() {
  const [params, setParams] = useSearchParams();
  const currentWeek = toLocalDate(weekOf(new Date())[0]);
  const weekParam = params.get('week');
  // Неделя хранится в адресе, чтобы возврат из соседних разделов открывал тот же обзор
  const weekStart: DateString =
    weekParam && isDateOnly(weekParam) ? toLocalDate(weekOf(noon(weekParam))[0]) : currentWeek;
  const setWeekStart = (next: DateString) => {
    const nextParams = new URLSearchParams(params);
    if (next === currentWeek) nextParams.delete('week');
    else nextParams.set('week', next);
    setParams(nextParams, { replace: true });
  };
  const reviewUrl = weekStart === currentWeek ? '/review' : `/review?week=${weekStart}`;
  const back = backState(reviewUrl, ru.review.title);
  const review = useReview(weekStart);

  return (
    <>
      <PageHeader title={ru.review.title} subtitle={ru.review.subtitle} />

      <div className="mb-4">
        <WeekNav
          weekStart={weekStart}
          onChange={setWeekStart}
          previousLabel={ru.review.previous}
          nextLabel={ru.review.next}
          thisWeekLabel={ru.review.thisWeek}
        />
      </div>

      {review.isPending ? (
        <Spinner className="m-8" />
      ) : review.isError ? (
        <ErrorState
          message={ru.common.loadingError}
          detail={errorMessage(review.error)}
          onRetry={() => void review.refetch()}
        />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label={ru.review.completed} value={String(review.data.tasksCompleted)} />
            <StatCard label={ru.review.created} value={String(review.data.tasksCreated)} />
            <StatCard label={ru.review.meetings} value={formatMinutes(review.data.meetingMinutes)} />
            <StatCard label={ru.review.pomodoro} value={formatMinutes(review.data.pomodoroMinutes)} />
            <StatCard
              label={ru.review.habits}
              value={`${habitPercent(review.data.habitChecks, review.data.habitTarget)}%`}
              hint={formatTemplate(ru.review.habitsValue, {
                done: review.data.habitChecks,
                target: review.data.habitTarget,
              })}
            />
            <StatCard label={ru.review.overdue} value={String(review.data.tasksOverdueNow)} />
            <StatCard
              label={ru.review.inbox}
              value={String(review.data.inboxCount)}
              hint={
                review.data.inboxCount > 0
                  ? formatTemplate(ru.review.inboxBreakdown, {
                      tasks: review.data.inboxTasks,
                      notes: review.data.inboxNotes,
                    })
                  : undefined
              }
            />
          </div>

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-5">
              <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
                <h2 className="text-base font-semibold">{ru.review.chartTitle}</h2>
                <div className="mt-4 h-56" aria-hidden="true">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={review.data.tasksCompletedPerDay.map((count, index) => ({
                        day: WEEKDAYS_SHORT[index] ?? '',
                        count,
                      }))}
                      margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                      <XAxis
                        dataKey="day"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                      />
                      <YAxis
                        width={28}
                        allowDecimals={false}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
                        contentStyle={{
                          background: 'var(--background)',
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                          fontSize: 12,
                          color: 'var(--foreground)',
                        }}
                        labelStyle={{ color: 'var(--muted-foreground)' }}
                        formatter={(value) => String(value)}
                      />
                      <Bar
                        dataKey="count"
                        name={ru.review.completed}
                        fill="#6366f1"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
                <h2 className="text-base font-semibold">{ru.review.projectsTitle}</h2>
                {review.data.projects.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">{ru.review.projectsEmpty}</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {review.data.projects.map((project) => {
                      const percent = project.total > 0 ? Math.round((project.done / project.total) * 100) : 0;
                      const color = PROJECT_COLOR_HEX[project.color] ?? '#6366f1';
                      return (
                        <li key={project.id}>
                          <Link
                            to={`/projects/${project.id}`}
                            state={back}
                            className="block rounded-lg border border-border bg-background/60 px-3 py-2.5 transition-colors hover:bg-muted"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex min-w-0 items-center gap-2">
                                <ProjectDot color={project.color} />
                                <span className="truncate text-sm font-medium">{project.title}</span>
                              </span>
                              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                                {formatTemplate(ru.review.projectProgress, {
                                  done: project.done,
                                  total: project.total,
                                })}
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${percent}%`, backgroundColor: color }}
                              />
                            </div>
                            <p className="mt-1.5 text-xs text-muted-foreground">
                              {project.deadline
                                ? formatTemplate(ru.review.deadline, { date: formatDayMonth(noon(project.deadline)) })
                                : ru.review.noDeadline}
                            </p>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {review.data.projectsWithoutNextStep.length > 0 && (
                <section className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 sm:p-5">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-amber-700 dark:text-amber-400">
                    <AlertTriangle size={16} />
                    {ru.review.noNextStepTitle}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">{ru.review.noNextStepHint}</p>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {review.data.projectsWithoutNextStep.map((project) => (
                      <li key={project.id}>
                        <Link
                          to={`/projects/${project.id}`}
                          state={back}
                          className={buttonVariants({ variant: 'outline', size: 'sm' })}
                        >
                          {project.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>

            <aside className="min-w-0 space-y-5">
              <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
                <h2 className="text-base font-semibold">{ru.review.checklistTitle}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{ru.review.checklistHint}</p>
                <ul className="mt-2 divide-y divide-border">
                  {[
                    {
                      key: 'inbox-tasks',
                      done: review.data.inboxTasks === 0,
                      label: ru.review.checkInboxTasks,
                      count: review.data.inboxTasks,
                      to: '/tasks?scope=inbox',
                    },
                    {
                      key: 'inbox-notes',
                      done: review.data.inboxNotes === 0,
                      label: ru.review.checkInboxNotes,
                      count: review.data.inboxNotes,
                      to: '/notes?filter=inbox',
                    },
                    {
                      key: 'overdue',
                      done: review.data.tasksOverdueNow === 0,
                      label: ru.review.checkOverdue,
                      count: review.data.tasksOverdueNow,
                      to: '/tasks',
                    },
                    {
                      key: 'projects',
                      done: review.data.projectsWithoutNextStep.length === 0,
                      label: ru.review.checkProjects,
                      count: review.data.projectsWithoutNextStep.length,
                      to: '/projects',
                    },
                  ].map((item) => (
                    <li key={item.key}>
                      <Link
                        to={item.to}
                        state={back}
                        className="flex items-center gap-2.5 py-2 text-sm transition-colors hover:text-primary"
                      >
                        <span
                          title={item.done ? ru.review.statusDone : ru.review.statusPending}
                          className="inline-flex shrink-0"
                        >
                          {item.done ? (
                            <CheckCircle2 size={17} className="text-emerald-500" aria-hidden="true" />
                          ) : (
                            <AlertCircle size={17} className="text-amber-500" aria-hidden="true" />
                          )}
                        </span>
                        <span className={cn('min-w-0 flex-1', item.done && 'text-muted-foreground')}>
                          {item.label}
                        </span>
                        {item.count > 0 && <Badge tone="danger">{item.count}</Badge>}
                        <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
                  <li>
                    <Link
                      to="/planner"
                      state={back}
                      className="flex items-center gap-2.5 py-2 text-sm transition-colors hover:text-primary"
                    >
                      <CalendarRange size={17} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1">{ru.review.checkPlan}</span>
                      <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                </ul>
              </section>
            </aside>
          </div>
        </div>
      )}
    </>
  );
}
