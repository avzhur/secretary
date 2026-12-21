import { useEffect } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router';
import { AppLayout } from '@/components/layout/AppLayout';
import { ErrorState, Spinner } from '@/components/ui/primitives';
import { ru } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { useSettings } from '@/lib/queries';
import { applyTheme, useUiStore } from '@/stores/ui';
import { NotFoundPage } from '@/pages/NotFound';
import { OnboardingPage } from '@/pages/Onboarding';
import { SettingsPage } from '@/pages/Settings';
import { TodayPage } from '@/pages/Today';
import { TasksPage } from '@/pages/Tasks';
import { ProjectsPage } from '@/pages/Projects';
import { ProjectPage } from '@/pages/Project';
import { MeetingsPage } from '@/pages/Meetings';
import { NotesPage } from '@/pages/Notes';
import { CalendarPage } from '@/pages/Calendar';
import { HabitsPage } from '@/pages/Habits';
import { PomodoroPage } from '@/pages/Pomodoro';
import { ReviewPage } from '@/pages/Review';
import { PlannerPage } from '@/pages/Planner';
import { TrashPage } from '@/pages/Trash';

/** Следит за темой: применяет её сразу и при смене системной темы. */
function ThemeGuard() {
  const theme = useUiStore((state) => state.theme);

  useEffect(() => {
    applyTheme(theme);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme(theme);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme]);

  return null;
}

function Splash() {
  return (
    <div className="flex h-dvh items-center justify-center gap-3 text-sm text-muted-foreground">
      <Spinner />
      {ru.load.waiting}
    </div>
  );
}

/** Пускает в приложение после первого запуска. */
function RequireOnboarding() {
  const settings = useSettings();

  if (settings.isPending) return <Splash />;
  if (settings.isError) {
    return (
      <div className="flex h-dvh items-center justify-center p-6">
        <ErrorState
          message={ru.load.failed}
          detail={errorMessage(settings.error)}
          onRetry={() => void settings.refetch()}
        />
      </div>
    );
  }
  if (!settings.data.onboardingDone) return <Navigate to="/welcome" replace />;
  return <Outlet />;
}

export function App() {
  return (
    <BrowserRouter>
      <ThemeGuard />
      <Routes>
        <Route path="/welcome" element={<OnboardingPage />} />
        <Route element={<RequireOnboarding />}>
          <Route element={<AppLayout />}>
            <Route index element={<TodayPage />} />
            <Route path="today" element={<TodayPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:id" element={<ProjectPage />} />
            <Route path="meetings" element={<MeetingsPage />} />
            <Route path="notes/:id?" element={<NotesPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="habits" element={<HabitsPage />} />
            <Route path="pomodoro" element={<PomodoroPage />} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="planner" element={<PlannerPage />} />
            <Route path="trash" element={<TrashPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
