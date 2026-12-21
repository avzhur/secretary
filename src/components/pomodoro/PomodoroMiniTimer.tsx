import { useNavigate } from 'react-router';
import { Pause, Play, Timer } from 'lucide-react';
import { POMODORO_DURATIONS, formatCountdown, type PomodoroPhase } from '@/lib/pomodoro';
import { usePomodoroRemaining } from '@/lib/usePomodoro';
import { usePomodoroStore } from '@/stores/pomodoro';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';

const PHASE_TONE: Record<PomodoroPhase, string> = {
  focus: 'text-primary',
  short: 'text-emerald-600 dark:text-emerald-400',
  long: 'text-amber-600 dark:text-amber-400',
};

/** Мини-таймер помодоро в верхней панели: остаток, пуск/пауза и переход к таймеру. */
export function PomodoroMiniTimer() {
  const navigate = useNavigate();
  const phase = usePomodoroStore((state) => state.phase);
  const running = usePomodoroStore((state) => state.running);
  const remainingMs = usePomodoroStore((state) => state.remainingMs);
  const start = usePomodoroStore((state) => state.start);
  const pause = usePomodoroStore((state) => state.pause);
  const remaining = usePomodoroRemaining();
  const time = formatCountdown(remaining);
  const fresh = remaining >= POMODORO_DURATIONS[phase] && remainingMs >= POMODORO_DURATIONS[phase];

  return (
    <div className="flex h-9 shrink-0 items-center rounded-lg border border-border bg-surface">
      <button
        type="button"
        onClick={() => void navigate('/pomodoro')}
        aria-label={ru.pomodoro.timer}
        title={ru.pomodoro.timer}
        className="flex h-full items-center gap-1.5 rounded-l-lg pl-2.5 pr-2 text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Timer size={16} className={cn('shrink-0', running && PHASE_TONE[phase])} />
        <span className={cn('hidden text-xs font-medium tabular-nums sm:inline', running ? PHASE_TONE[phase] : 'text-foreground')}>
          {time}
        </span>
      </button>
      <button
        type="button"
        onClick={() => (running ? pause() : start())}
        aria-label={running ? ru.pomodoro.pause : fresh ? ru.pomodoro.start : ru.pomodoro.resume}
        title={running ? ru.pomodoro.pause : fresh ? ru.pomodoro.start : ru.pomodoro.resume}
        className="flex h-full w-8 items-center justify-center rounded-r-lg border-l border-border text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {running ? <Pause size={14} /> : <Play size={14} />}
      </button>
    </div>
  );
}
