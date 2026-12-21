/** Режимы таймера помодоро. */
export type PomodoroPhase = 'focus' | 'short' | 'long';

/** Длительности фаз в миллисекундах: 25 минут работы, 5 — короткий перерыв, 15 — длинный. */
export const POMODORO_DURATIONS: Record<PomodoroPhase, number> = {
  focus: 25 * 60 * 1000,
  short: 5 * 60 * 1000,
  long: 15 * 60 * 1000,
};

/** После стольких завершённых фокус-сессий положен длинный перерыв. */
export const LONG_BREAK_EVERY = 4;

/**
 * Следующая фаза. После фокуса — перерыв (каждый четвёртый — длинный),
 * после любого перерыва — снова фокус.
 */
export function nextPhase(phase: PomodoroPhase, completedFocus: number): PomodoroPhase {
  if (phase !== 'focus') return 'focus';
  return completedFocus > 0 && completedFocus % LONG_BREAK_EVERY === 0 ? 'long' : 'short';
}

/** Остаток времени в формате ММ:СС; секунды округляются вверх, чтобы «00:00» значило «время вышло». */
export function formatCountdown(milliseconds: number): string {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Сколько осталось до конца фазы; без отметки конца — сохранённый остаток. */
export function remainingTime(endsAt: number | null, now: number, fallback: number): number {
  return endsAt === null ? Math.max(0, fallback) : Math.max(0, endsAt - now);
}

/** Доля прошедшего времени фазы от 0 до 1 — для полосы прогресса. */
export function phaseProgress(phase: PomodoroPhase, remaining: number): number {
  const total = POMODORO_DURATIONS[phase];
  return Math.min(1, Math.max(0, 1 - remaining / total));
}

/** Номер фокуса внутри цикла (1–4) — для подписи «3 из 4 до длинного перерыва». */
export function cycleStep(completedFocus: number): number {
  const step = completedFocus % LONG_BREAK_EVERY;
  return step === 0 && completedFocus > 0 ? LONG_BREAK_EVERY : step;
}

/** Сколько фокусов уже сделано сегодня — цикл не переезжает через полночь. */
export function cycleToday(cycle: number, cycleDate: string, today: string): number {
  return cycleDate === today ? cycle : 0;
}

export interface PomodoroProgress {
  phase: PomodoroPhase;
  cycle: number;
}

/**
 * Фаза и счётчик цикла после завершения текущей фазы:
 * фокус увеличивает счётчик, длинный перерыв закрывает цикл, короткий — сохраняет.
 */
export function afterPhase(phase: PomodoroPhase, cycle: number, cycleDate: string, today: string): PomodoroProgress {
  const done = cycleToday(cycle, cycleDate, today);
  if (phase === 'focus') {
    const nextCycle = done + 1;
    return { phase: nextPhase('focus', nextCycle), cycle: nextCycle };
  }
  if (phase === 'long') return { phase: 'focus', cycle: 0 };
  return { phase: 'focus', cycle: done };
}

/** Фаза и счётчик цикла после пропуска текущей фазы: фокус не засчитывается. */
export function afterSkip(phase: PomodoroPhase, cycle: number, cycleDate: string, today: string): PomodoroProgress {
  const done = cycleToday(cycle, cycleDate, today);
  if (phase === 'focus') return { phase: 'short', cycle: done };
  if (phase === 'long') return { phase: 'focus', cycle: 0 };
  return { phase: 'focus', cycle: done };
}
