import { Outlet, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { ReminderNotice } from '@shared/types';
import { AssistantPanel } from '@/components/assistant/AssistantPanel';
import { GlobalHotkeys } from '@/components/layout/GlobalHotkeys';
import { PomodoroTicker } from '@/components/pomodoro/PomodoroTicker';
import { useServerEvents } from '@/lib/sse';
import { cn } from '@/lib/cn';
import { ru } from '@/i18n/ru';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

export function AppLayout() {
  const navigate = useNavigate();
  useServerEvents((event, data) => {
    if (event !== 'reminder') return;
    const notice = data as ReminderNotice;
    const url = notice.url;
    toast(notice.title, {
      description: notice.body,
      duration: 12_000,
      action: { label: ru.quickAdd.open, onClick: () => void navigate(url) },
    });
    // Если вкладка свёрнута и браузеру разрешены уведомления — показываем системное
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
      try {
        const popup = new Notification(notice.title, { body: notice.body, tag: `reminder-${notice.type}-${notice.id}` });
        popup.onclick = () => {
          window.focus();
          void navigate(url);
          popup.close();
        };
      } catch {
        // Некоторые браузеры не дают показать уведомление — всплывашка в приложении уже показана
      }
    }
  });
  const { pathname } = useLocation();
  // Календарю нужна вся ширина окна
  const wide = pathname.startsWith('/calendar');

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 overflow-y-auto">
          <div className={cn('mx-auto w-full px-4 pt-6 pb-16 sm:px-6', wide ? 'max-w-none' : 'max-w-6xl')}>
            <Outlet />
          </div>
        </main>
      </div>
      <GlobalHotkeys />
      <PomodoroTicker />
      <AssistantPanel />
    </div>
  );
}
