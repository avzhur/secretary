import { useNavigate } from 'react-router';
import { Bot, Menu, PanelLeft, Plus, Search } from 'lucide-react';
import { weatherInfo } from '@shared/constants';
import { Button, Kbd } from '@/components/ui/primitives';
import { PomodoroMiniTimer } from '@/components/pomodoro/PomodoroMiniTimer';
import { WeatherIcon } from '@/components/weather/WeatherIcon';
import { ru } from '@/i18n/ru';
import { useWeather } from '@/lib/queries';
import { useUiStore } from '@/stores/ui';
import { ThemeSwitch } from './ThemeSwitch';

export function Topbar() {
  const navigate = useNavigate();
  const collapsed = useUiStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen);
  const assistantOpen = useUiStore((state) => state.assistantOpen);
  const set = useUiStore((state) => state.set);
  const weather = useWeather();
  const current = weather.data;

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-3 sm:px-4">
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden"
        aria-label={ru.nav.openMenu}
        onClick={() => setSidebarOpen(true)}
      >
        <Menu size={18} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="hidden md:inline-flex"
        aria-label={collapsed ? ru.nav.expandSidebar : ru.nav.collapseSidebar}
        onClick={toggleSidebar}
      >
        <PanelLeft size={18} />
      </Button>

      <button
        type="button"
        onClick={() => set({ paletteOpen: true })}
        aria-label={ru.palette.placeholder}
        className="ml-1 flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:ml-2 sm:max-w-sm"
      >
        <Search size={15} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">{ru.palette.placeholder}</span>
        <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
      </button>

      <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
        <PomodoroMiniTimer />
        {current && (
          <button
            type="button"
            onClick={() => void navigate('/')}
            title={`${current.city?.name ?? ru.weather.title} — ${weatherInfo(current.current.weatherCode).label}`}
            className="hidden h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
          >
            <WeatherIcon code={current.current.weatherCode} isDay={current.current.isDay} size={16} />
            <span className="tabular-nums">{`${Math.round(current.current.temperature)}°`}</span>
          </button>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={ru.nav.assistant}
          aria-pressed={assistantOpen}
          title={`${ru.nav.assistant} (Ctrl+J)`}
          onClick={() => set({ assistantOpen: !assistantOpen })}
        >
          <Bot size={18} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={ru.quickAdd.button}
          title={`${ru.quickAdd.button} (N)`}
          onClick={() => set({ quickAddOpen: true })}
        >
          <Plus size={18} />
        </Button>
        <ThemeSwitch />
      </div>
    </header>
  );
}
