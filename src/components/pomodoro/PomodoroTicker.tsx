import { useEffect } from 'react';
import { toast } from 'sonner';
import { POMODORO_DURATIONS } from '@/lib/pomodoro';
import { ru } from '@/i18n/ru';
import { useAddPomodoroSession } from '@/lib/queries';
import { usePomodoroStore } from '@/stores/pomodoro';

/** Системное уведомление о конце фазы, если вкладка свёрнута и уведомления разрешены. */
function notify(body: string): void {
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
    try {
      new Notification(ru.pomodoro.title, { body, tag: 'pomodoro' });
    } catch {
      // Некоторые браузеры не дают показать уведомление — всплывашка уже показана
    }
  }
}

const DONE_MESSAGES: Record<'short' | 'long', string> = {
  short: ru.pomodoro.shortDone,
  long: ru.pomodoro.longDone,
};

/**
 * Завершает фазу помодоро по часам и записывает фокус-сессии в историю.
 * Часы тикают, пока приложение открыто; остальное время считает store.
 */
export function PomodoroTicker() {
  const { mutate } = useAddPomodoroSession();

  useEffect(() => {
    const tick = () => {
      const state = usePomodoroStore.getState();
      if (!state.running || state.endsAt === null) return;
      const now = Date.now();
      if (now < state.endsAt) {
        usePomodoroStore.setState({ now });
        return;
      }
      const scheduledEnd = state.endsAt;
      const finished = state.complete(now);
      if (finished === 'focus') {
        mutate({
          taskId: state.taskId,
          kind: 'focus',
          startedAt: new Date(scheduledEnd - POMODORO_DURATIONS.focus).toISOString(),
          endedAt: new Date(scheduledEnd).toISOString(),
        });
        toast.success(ru.pomodoro.focusDone);
        notify(ru.pomodoro.focusDone);
        return;
      }
      const message = DONE_MESSAGES[finished];
      toast(message);
      notify(message);
    };
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [mutate]);

  return null;
}
