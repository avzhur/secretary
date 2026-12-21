import type { LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router';
import {
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  FolderKanban,
  ListChecks,
  ListTodo,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
  StickyNote,
  Sun,
  Timer,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Tooltip } from '@/components/ui/overlays';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { useUiStore } from '@/stores/ui';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

interface NavGroup {
  title: string | null;
  items: ReadonlyArray<NavItem>;
}

const GROUPS: ReadonlyArray<NavGroup> = [
  {
    title: null,
    items: [
      { to: '/', label: ru.nav.today, icon: Sun },
      { to: '/tasks', label: ru.nav.tasks, icon: ListTodo },
      { to: '/projects', label: ru.nav.projects, icon: FolderKanban },
      { to: '/meetings', label: ru.nav.meetings, icon: Users },
      { to: '/calendar', label: ru.nav.calendar, icon: CalendarDays },
    ],
  },
  { title: ru.nav.groupKnowledge, items: [{ to: '/notes', label: ru.nav.notes, icon: StickyNote }] },
  {
    title: ru.nav.groupProductivity,
    items: [
      { to: '/habits', label: ru.nav.habits, icon: ListChecks },
      { to: '/pomodoro', label: ru.nav.pomodoro, icon: Timer },
      { to: '/review', label: ru.nav.review, icon: ClipboardCheck },
      { to: '/planner', label: ru.nav.planner, icon: CalendarRange },
    ],
  },
  {
    title: null,
    items: [
      { to: '/trash', label: ru.nav.trash, icon: Trash2 },
      { to: '/settings', label: ru.nav.settings, icon: Settings },
    ],
  },
];

export function Sidebar() {
  const collapsed = useUiStore((state) => state.sidebarCollapsed);
  const open = useUiStore((state) => state.sidebarOpen);
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);

  const content = (compact: boolean, mobile: boolean) => (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          'flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-3',
          (compact || mobile) && 'justify-between',
        )}
      >
        <NavLink
          to="/"
          onClick={() => setSidebarOpen(false)}
          className={cn('flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring', compact && 'justify-center')}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
            <Sparkles size={16} />
          </span>
          {!compact && <span className="truncate text-base font-semibold">{ru.app.name}</span>}
        </NavLink>
        {mobile && (
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label={ru.nav.closeMenu}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <nav aria-label={ru.nav.main} className={cn('flex-1 overflow-y-auto py-3', compact ? 'px-2' : 'px-3')}>
        {GROUPS.map((group, index) => (
          <div key={group.title ?? index} className={cn(index > 0 && 'mt-5')}>
            {group.title && (
              <p className={cn('mb-1 px-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground', compact && 'sr-only')}>
                {group.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const link = (
                  <NavLink
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        compact && 'justify-center px-0',
                        isActive
                          ? 'bg-accent text-accent-foreground'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      )
                    }
                  >
                    <item.icon size={18} className="shrink-0" />
                    {!compact && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
                return (
                  <li key={item.to}>
                    {compact ? <Tooltip content={item.label}>{link}</Tooltip> : link}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {!mobile && (
        <div className="border-t border-border p-3">
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? ru.nav.expandSidebar : ru.nav.collapseSidebar}
            className={cn(
              'flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
              collapsed && 'justify-center px-0',
            )}
          >
            {collapsed ? <PanelLeftOpen size={18} className="shrink-0" /> : <PanelLeftClose size={18} className="shrink-0" />}
            {!collapsed && <span className="truncate">{ru.nav.collapseSidebar}</span>}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={cn(
          'hidden shrink-0 border-r border-border bg-surface transition-[width] duration-200 md:block',
          collapsed ? 'w-14' : 'w-60',
        )}
      >
        {content(collapsed, false)}
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-slate-950/50 animate-overlay-in" onClick={() => setSidebarOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-border bg-surface shadow-xl">{content(false, true)}</aside>
        </div>
      )}
    </>
  );
}
