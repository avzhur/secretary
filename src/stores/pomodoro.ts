import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { toLocalDate } from '@shared/recurrence';
import {
  POMODORO_DURATIONS,
  afterPhase,
  afterSkip,
  cycleToday,
  remainingTime,
  type PomodoroPhase,
} from '@/lib/pomodoro';

interface PomodoroState {
  phase: PomodoroPhase;
  running: boolean;
  /** Момент окончания текущей фазы (мс от эпохи), пока таймер идёт */
  endsAt: number | null;
  /** Остаток текущей фазы, когда таймер на паузе или ещё не запущен */
  remainingMs: number;
  taskId: string | null;
  /** Завершённых фокус-сессий в текущем цикле */
  cycle: number;
  /** Дата, к которой относится цикл: на новый день счёт начинается заново */
  cycleDate: string;
  /** Текущее время по последнему тику — для перерисовки обратного отсчёта */
  now: number;
  setTask: (taskId: string | null) => void;
  start: () => void;
  pause: () => void;
  reset: () => void;
  skip: () => void;
  /** Завершает текущую фазу и переключает на следующую; возвращает завершённую фазу */
  complete: (now: number) => PomodoroPhase;
}

export const usePomodoroStore = create<PomodoroState>()(
  persist(
    (set, get) => ({
      phase: 'focus',
      running: false,
      endsAt: null,
      remainingMs: POMODORO_DURATIONS.focus,
      taskId: null,
      cycle: 0,
      cycleDate: toLocalDate(new Date()),
      now: Date.now(),
      setTask: (taskId) => set({ taskId }),
      start: () =>
        set((state) => {
          const now = Date.now();
          const today = toLocalDate(new Date(now));
          const cycle = cycleToday(state.cycle, state.cycleDate, today);
          const remaining = state.running ? remainingTime(state.endsAt, now, state.remainingMs) : state.remainingMs;
          return {
            running: true,
            endsAt: now + remaining,
            remainingMs: remaining,
            cycle,
            cycleDate: today,
            now,
          };
        }),
      pause: () =>
        set((state) => {
          if (!state.running) return {};
          const now = Date.now();
          const remaining = remainingTime(state.endsAt, now, state.remainingMs);
          return { running: false, endsAt: null, remainingMs: remaining, now };
        }),
      reset: () =>
        set((state) => ({
          running: false,
          endsAt: null,
          remainingMs: POMODORO_DURATIONS[state.phase],
          now: Date.now(),
        })),
      skip: () =>
        set((state) => {
          const now = Date.now();
          const today = toLocalDate(new Date(now));
          const next = afterSkip(state.phase, state.cycle, state.cycleDate, today);
          return {
            phase: next.phase,
            running: false,
            endsAt: null,
            remainingMs: POMODORO_DURATIONS[next.phase],
            cycle: next.cycle,
            cycleDate: today,
            now,
          };
        }),
      complete: (now) => {
        const state = get();
        const finished = state.phase;
        const today = toLocalDate(new Date(now));
        const next = afterPhase(state.phase, state.cycle, state.cycleDate, today);
        set({
          phase: next.phase,
          running: false,
          endsAt: null,
          remainingMs: POMODORO_DURATIONS[next.phase],
          cycle: next.cycle,
          cycleDate: today,
          now,
        });
        return finished;
      },
    }),
    {
      name: 'secretary-pomodoro',
      partialize: (state) => ({
        phase: state.phase,
        running: state.running,
        endsAt: state.endsAt,
        remainingMs: state.remainingMs,
        taskId: state.taskId,
        cycle: state.cycle,
        cycleDate: state.cycleDate,
      }),
    },
  ),
);
