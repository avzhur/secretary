import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Command } from 'cmdk';
import { useNavigate } from 'react-router';
import {
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  FolderKanban,
  Keyboard,
  ListChecks,
  ListTodo,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  StickyNote,
  Sun,
  Timer,
  Trash2,
  Users,
} from 'lucide-react';
import type { SearchResultItem } from '@shared/types';
import { Dialog } from '@/components/ui/overlays';
import { Kbd, Spinner } from '@/components/ui/primitives';
import { useSearch } from '@/lib/queries';
import { useUiStore } from '@/stores/ui';
import { ru } from '@/i18n/ru';

interface PaletteCommand {
  id: string;
  label: string;
  icon: ReactNode;
  group: 'navigation' | 'actions';
  run: () => void;
}

const ITEM_CLASS =
  'flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-sm outline-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground [&_svg]:shrink-0 [&_svg]:text-muted-foreground';

function resultTitle(item: SearchResultItem): string {
  return item.subtitle ? `${item.title} — ${item.subtitle}` : item.title;
}

function resultUrl(item: SearchResultItem): string {
  if (item.type === 'task') return `/tasks?open=${item.id}`;
  if (item.type === 'note') return `/notes/${item.id}`;
  if (item.type === 'project') return `/projects/${item.id}`;
  return item.date ? `/calendar?date=${item.date}` : '/calendar';
}

function resultIcon(item: SearchResultItem): ReactNode {
  if (item.type === 'task') return <ListTodo size={15} />;
  if (item.type === 'note') return <StickyNote size={15} />;
  if (item.type === 'project') return <FolderKanban size={15} />;
  return <CalendarDays size={15} />;
}

/** Палитра Ctrl+K: поиск по всем данным и команды приложения. */
export function CommandPalette() {
  const open = useUiStore((state) => state.paletteOpen);
  const set = useUiStore((state) => state.set);
  return <PaletteBody key={open ? 'open' : 'closed'} open={open} onOpenChange={(next) => set({ paletteOpen: next })} />;
}

function PaletteBody({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const set = useUiStore((state) => state.set);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);

  const search = useSearch(debounced);

  const commands = useMemo<PaletteCommand[]>(() => {
    const run = (action: () => void) => () => {
      onOpenChange(false);
      action();
    };
    return [
      { id: 'go-today', label: ru.palette.goToday, icon: <Sun size={15} />, group: 'navigation', run: run(() => void navigate('/')) },
      { id: 'go-tasks', label: ru.palette.goTasks, icon: <ListTodo size={15} />, group: 'navigation', run: run(() => void navigate('/tasks')) },
      { id: 'go-projects', label: ru.palette.goProjects, icon: <FolderKanban size={15} />, group: 'navigation', run: run(() => void navigate('/projects')) },
      { id: 'go-meetings', label: ru.palette.goMeetings, icon: <Users size={15} />, group: 'navigation', run: run(() => void navigate('/meetings')) },
      { id: 'go-calendar', label: ru.palette.goCalendar, icon: <CalendarDays size={15} />, group: 'navigation', run: run(() => void navigate('/calendar')) },
      { id: 'go-notes', label: ru.palette.goNotes, icon: <StickyNote size={15} />, group: 'navigation', run: run(() => void navigate('/notes')) },
      { id: 'go-habits', label: ru.palette.goHabits, icon: <ListChecks size={15} />, group: 'navigation', run: run(() => void navigate('/habits')) },
      { id: 'go-pomodoro', label: ru.palette.goPomodoro, icon: <Timer size={15} />, group: 'navigation', run: run(() => void navigate('/pomodoro')) },
      { id: 'go-review', label: ru.palette.goReview, icon: <ClipboardCheck size={15} />, group: 'navigation', run: run(() => void navigate('/review')) },
      { id: 'go-planner', label: ru.palette.goPlanner, icon: <CalendarRange size={15} />, group: 'navigation', run: run(() => void navigate('/planner')) },
      { id: 'go-trash', label: ru.palette.goTrash, icon: <Trash2 size={15} />, group: 'navigation', run: run(() => void navigate('/trash')) },
      { id: 'go-settings', label: ru.palette.goSettings, icon: <Settings size={15} />, group: 'navigation', run: run(() => void navigate('/settings')) },
      { id: 'new-task', label: ru.palette.newTask, icon: <Plus size={15} />, group: 'actions', run: run(() => void navigate('/tasks?new=1')) },
      { id: 'new-event', label: ru.palette.newEvent, icon: <CalendarDays size={15} />, group: 'actions', run: run(() => void navigate('/calendar?new=event')) },
      { id: 'new-meeting', label: ru.palette.newMeeting, icon: <Users size={15} />, group: 'actions', run: run(() => void navigate('/calendar?new=meeting')) },
      { id: 'new-note', label: ru.palette.newNote, icon: <StickyNote size={15} />, group: 'actions', run: run(() => void navigate('/notes?new=1')) },
      { id: 'quick-add', label: ru.palette.quickAdd, icon: <Plus size={15} />, group: 'actions', run: run(() => set({ quickAddOpen: true })) },
      { id: 'theme-light', label: ru.palette.themeLight, icon: <Sun size={15} />, group: 'actions', run: run(() => set({ theme: 'light' })) },
      { id: 'theme-dark', label: ru.palette.themeDark, icon: <Moon size={15} />, group: 'actions', run: run(() => set({ theme: 'dark' })) },
      { id: 'theme-system', label: ru.palette.themeSystem, icon: <Monitor size={15} />, group: 'actions', run: run(() => set({ theme: 'system' })) },
      { id: 'hotkeys', label: ru.palette.hotkeys, icon: <Keyboard size={15} />, group: 'actions', run: run(() => set({ hotkeysOpen: true })) },
    ];
  }, [navigate, onOpenChange, set]);

  const q = query.trim().toLowerCase();
  const visible = q ? commands.filter((command) => command.label.toLowerCase().includes(q)) : commands;
  const navigation = visible.filter((command) => command.group === 'navigation');
  const actions = visible.filter((command) => command.group === 'actions');
  const results = debounced ? (search.data ?? []) : [];
  const searching = debounced !== '' && search.isFetching;

  const pickResult = (item: SearchResultItem) => {
    onOpenChange(false);
    void navigate(resultUrl(item));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={ru.palette.placeholder} hideTitle size="md">
      <Command
        shouldFilter={false}
        loop
        label={ru.palette.placeholder}
        className="-mx-6 -mb-6 -mt-4 flex flex-col"
      >
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search size={16} className="shrink-0 text-muted-foreground" />
          <Command.Input
            autoFocus
            value={query}
            onValueChange={setQuery}
            placeholder={ru.palette.placeholder}
            className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {searching && <Spinner className="shrink-0" />}
        </div>
        <Command.List className="max-h-96 overflow-y-auto p-2">
          <Command.Empty className="py-6 text-center text-sm text-muted-foreground">{ru.palette.empty}</Command.Empty>

          {results.length > 0 && (
            <Command.Group
              heading={ru.palette.results}
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              {results.map((item) => (
                <Command.Item
                  key={`${item.type}-${item.id}`}
                  value={`result-${item.type}-${item.id}`}
                  onSelect={() => pickResult(item)}
                  className={ITEM_CLASS}
                >
                  {resultIcon(item)}
                  <span className="min-w-0 flex-1 truncate">{resultTitle(item)}</span>
                  {item.date && <span className="shrink-0 text-xs text-muted-foreground">{item.date}</span>}
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {navigation.length > 0 && (
            <Command.Group
              heading={ru.palette.navigation}
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              {navigation.map((command) => (
                <Command.Item
                  key={command.id}
                  value={`cmd-${command.id}`}
                  onSelect={command.run}
                  className={ITEM_CLASS}
                >
                  {command.icon}
                  {command.label}
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {actions.length > 0 && (
            <Command.Group
              heading={ru.palette.commands}
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              {actions.map((command) => (
                <Command.Item
                  key={command.id}
                  value={`cmd-${command.id}`}
                  onSelect={command.run}
                  className={ITEM_CLASS}
                >
                  {command.icon}
                  {command.label}
                </Command.Item>
              ))}
            </Command.Group>
          )}
        </Command.List>
        <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            {ru.palette.hint}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Kbd>Esc</Kbd>
            {ru.common.close}
          </span>
        </div>
      </Command>
    </Dialog>
  );
}
