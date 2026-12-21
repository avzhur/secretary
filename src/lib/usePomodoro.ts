import { POMODORO_DURATIONS, remainingTime } from './pomodoro';
import { usePomodoroStore } from '@/stores/pomodoro';

/**
 * Остаток текущей фазы помодоро в миллисекундах.
 * Пока таймер идёт, тикер в оболочке обновляет время в store и перерисовывает подписчиков.
 */
export function usePomodoroRemaining(): number {
  const phase = usePomodoroStore((state) => state.phase);
  const running = usePomodoroStore((state) => state.running);
  const endsAt = usePomodoroStore((state) => state.endsAt);
  const remainingMs = usePomodoroStore((state) => state.remainingMs);
  const now = usePomodoroStore((state) => state.now);

  if (!running || endsAt === null) return remainingMs;
  return Math.min(POMODORO_DURATIONS[phase], remainingTime(endsAt, now, remainingMs));
}
