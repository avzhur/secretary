import { Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import { toLocalDate } from '@shared/recurrence';
import { formatMinutes } from '@shared/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { SimpleSelect } from '@/components/ui/forms';
import { Badge, Button, Spinner } from '@/components/ui/primitives';
import {
  LONG_BREAK_EVERY,
  POMODORO_DURATIONS,
  cycleStep,
  cycleToday,
  formatCountdown,
  phaseProgress,
  type PomodoroPhase,
} from '@/lib/pomodoro';
import { usePomodoroRemaining } from '@/lib/usePomodoro';
import { ru, formatTemplate } from '@/i18n/ru';
import { usePomodoroToday, useTasks } from '@/lib/queries';
import { usePomodoroStore } from '@/stores/pomodoro';
import { cn } from '@/lib/cn';

const NO_TASK = 'none';

const PHASE_LABEL: Record<PomodoroPhase, string> = {
  focus: ru.pomodoro.focus,
  short: ru.pomodoro.short,
  long: ru.pomodoro.long,
};

const PHASE_TEXT: Record<PomodoroPhase, string> = {
  focus: 'text-primary',
  short: 'text-emerald-600 dark:text-emerald-400',
  long: 'text-amber-600 dark:text-amber-400',
};

const PHASE_BAR: Record<PomodoroPhase, string> = {
  focus: 'bg-primary',
  short: 'bg-emerald-500',
  long: 'bg-amber-500',
};

/** Помодоро: таймер 25/5 с длинным перерывом, привязка к задаче и итоги дня. */
export function PomodoroPage() {
  const phase = usePomodoroStore((state) => state.phase);
  const running = usePomodoroStore((state) => state.running);
  const taskId = usePomodoroStore((state) => state.taskId);
  const cycle = usePomodoroStore((state) => state.cycle);
  const cycleDate = usePomodoroStore((state) => state.cycleDate);
  const setTask = usePomodoroStore((state) => state.setTask);
  const start = usePomodoroStore((state) => state.start);
  const pause = usePomodoroStore((state) => state.pause);
  const reset = usePomodoroStore((state) => state.reset);
  const skip = usePomodoroStore((state) => state.skip);

  const remaining = usePomodoroRemaining();
  const tasks = useTasks({ status: ['todo', 'doing'] });
  const today = usePomodoroToday();

  const progress = phaseProgress(phase, remaining);
  const fresh = remaining >= POMODORO_DURATIONS[phase];
  const step = cycleStep(cycleToday(cycle, cycleDate, toLocalDate(new Date())));
  const taskList = tasks.data ?? [];
  const selectedTask = taskId && taskList.some((task) => task.id === taskId) ? taskId : NO_TASK;
  const statusLabel = running ? ru.pomodoro.running : fresh ? ru.pomodoro.idle : ru.pomodoro.paused;

  return (
    <>
      <PageHeader title={ru.pomodoro.title} subtitle={ru.pomodoro.subtitle} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section
          aria-label={ru.pomodoro.timer}
          className="rounded-xl border border-border bg-surface/60 p-6 text-center sm:p-8"
        >
          <div className="flex items-center justify-center gap-2">
            <Badge tone="primary">{PHASE_LABEL[phase]}</Badge>
            <span className="text-xs text-muted-foreground">{statusLabel}</span>
          </div>
          <p className={cn('mt-4 text-6xl font-semibold tabular-nums tracking-tight sm:text-7xl', PHASE_TEXT[phase])}>
            {formatCountdown(remaining)}
          </p>
          <div
            role="progressbar"
            aria-label={PHASE_LABEL[phase]}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="mx-auto mt-5 h-2 w-full max-w-md overflow-hidden rounded-full bg-muted"
          >
            <div
              className={cn('h-full rounded-full transition-[width] duration-500', PHASE_BAR[phase])}
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {formatTemplate(ru.pomodoro.cycle, { done: step, total: LONG_BREAK_EVERY })}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Button size="lg" className="min-w-36" onClick={running ? pause : start}>
              {running ? <Pause size={18} /> : <Play size={18} />}
              {running ? ru.pomodoro.pause : fresh ? ru.pomodoro.start : ru.pomodoro.resume}
            </Button>
            <Button size="lg" variant="outline" onClick={reset} disabled={!running && fresh}>
              <RotateCcw size={16} />
              {ru.pomodoro.reset}
            </Button>
            <Button size="lg" variant="ghost" onClick={skip}>
              <SkipForward size={16} />
              {ru.pomodoro.skip}
            </Button>
          </div>
        </section>

        <aside className="space-y-5">
          <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
            <h2 className="text-base font-semibold">{ru.pomodoro.task}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{ru.pomodoro.taskHint}</p>
            <SimpleSelect
              className="mt-3"
              aria-label={ru.pomodoro.task}
              value={selectedTask}
              onValueChange={(value) => setTask(value === NO_TASK ? null : value)}
              placeholder={ru.common.loading}
              disabled={tasks.isPending}
              options={[
                { value: NO_TASK, label: ru.pomodoro.noTask },
                ...taskList.map((task) => ({ value: task.id, label: task.title })),
              ]}
            />
          </section>

          <section className="rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
            <h2 className="text-base font-semibold">{ru.pomodoro.statsTitle}</h2>
            {today.isPending ? (
              <Spinner className="m-4" />
            ) : today.isError ? (
              <p className="mt-2 text-sm text-muted-foreground">{ru.common.loadingError}</p>
            ) : (
              <p className="mt-2 text-sm">
                {formatTemplate(ru.pomodoro.today, {
                  count: today.data.count,
                  minutes: formatMinutes(today.data.focusMinutes),
                })}
              </p>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
