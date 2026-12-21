import { useEffect, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { NotebookPen, Pin, Plus, Search } from 'lucide-react';
import { NoteEditor } from '@/components/notes/NoteEditor';
import { Button, EmptyState, ErrorState, Input, Spinner } from '@/components/ui/primitives';
import { Segmented } from '@/components/ui/tabs';
import type { NoteFilter } from '@/lib/endpoints';
import { displayTitle, noteSnippet } from '@/lib/notes';
import { errorMessage } from '@/lib/notify';
import { useCreateNote, useNotes } from '@/lib/queries';
import { ru, formatTemplate } from '@/i18n/ru';
import { cn } from '@/lib/cn';

type FilterKey = 'all' | 'pinned' | 'inbox';

const FILTERS: ReadonlyArray<{ value: FilterKey; label: string }> = [
  { value: 'all', label: ru.notes.all },
  { value: 'pinned', label: ru.notes.pinned },
  { value: 'inbox', label: ru.notes.inbox },
];

/** Заметки: слева список с поиском, справа редактор (адрес /notes/:id). */
export function NotesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const create = useCreateNote();

  const search = params.get('q') ?? '';
  const filterParam = params.get('filter');
  const filter: FilterKey = FILTERS.find((item) => item.value === filterParam)?.value ?? 'all';

  const listFilter: NoteFilter = {
    search: search || undefined,
    pinned: filter === 'pinned' ? true : undefined,
    inbox: filter === 'inbox' ? true : undefined,
  };
  const list = useNotes(listFilter);
  // Полный список — для подсказок [[ссылок]] и переходов по ним
  const index = useNotes({});

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value === '') next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const openNote = (next: string) => void navigate(next === '' ? '/notes' : `/notes/${next}`);

  const createNote = () => {
    create.mutate({ title: '', body: '' }, { onSuccess: (note) => openNote(note.id) });
  };

  // Команда палитры «Новая заметка»: /notes?new=1 создаёт пустую заметку и открывает её
  const newStarted = useRef(false);
  useEffect(() => {
    if (params.get('new') !== '1') {
      newStarted.current = false;
      return;
    }
    if (newStarted.current) return;
    newStarted.current = true;
    const next = new URLSearchParams(params);
    next.delete('new');
    setParams(next, { replace: true });
    create.mutate(
      { title: '', body: '' },
      {
        onSuccess: (note) => void navigate(`/notes/${note.id}`),
        onError: () => {
          newStarted.current = false;
        },
      },
    );
  }, [create, navigate, params, setParams]);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,290px)_minmax(0,1fr)]">
      <aside className="space-y-3 lg:sticky lg:top-0">
        <h1 className="text-xl font-semibold tracking-tight">{ru.notes.title}</h1>
        <Button className="w-full" onClick={createNote} disabled={create.isPending}>
          <Plus size={16} />
          {ru.notes.newNote}
        </Button>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label={ru.notes.searchPlaceholder}
            value={search}
            onChange={(event) => setParam('q', event.target.value)}
            placeholder={ru.notes.searchPlaceholder}
            className="pl-9"
          />
        </div>
        <Segmented
          ariaLabel={ru.notes.title}
          value={filter}
          onChange={(next) => setParam('filter', next === 'all' ? '' : next)}
          options={FILTERS}
          className="w-full [&>*]:flex-1 [&>*>*]:px-2"
        />
        <div className="max-h-[calc(100vh-15rem)] space-y-0.5 overflow-y-auto pr-1">
          {list.isPending ? (
            <Spinner className="m-4" />
          ) : list.isError ? (
            <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
          ) : (list.data ?? []).length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              {search || filter !== 'all' ? ru.notes.emptyFiltered : ru.notes.emptyTitle}
            </p>
          ) : (
            (list.data ?? []).map((note) => {
              const active = note.id === id;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => openNote(note.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'block w-full rounded-lg px-3 py-2 text-left transition-colors',
                    active ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{displayTitle(note)}</span>
                    {note.pinned && <Pin size={11} className="shrink-0 text-muted-foreground" aria-label={ru.notes.pin} />}
                  </span>
                  <span className={cn('mt-0.5 block truncate text-xs', active ? 'text-accent-foreground/70' : 'text-muted-foreground')}>
                    {noteSnippet(note, 80)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </aside>

      <section className="min-w-0">
        {id ? (
          <NoteEditor key={id} id={id} allNotes={index.data ?? []} onOpenNote={openNote} />
        ) : (
          <EmptyState
            icon={<NotebookPen />}
            title={ru.notes.title}
            hint={formatTemplate(ru.notes.emptyHint, { shortcut: ru.notes.shortcut })}
            className="min-h-72"
            action={
              <Button onClick={createNote} disabled={create.isPending}>
                {ru.notes.newNote}
              </Button>
            }
          />
        )}
      </section>
    </div>
  );
}
