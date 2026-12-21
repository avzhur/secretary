import { Pin } from 'lucide-react';
import type { Note } from '@shared/types';
import { ru } from '@/i18n/ru';
import { displayTitle, noteSnippet } from '@/lib/notes';

interface NoteCardProps {
  note: Note;
  onOpen: (note: Note) => void;
}

/** Заметка в списках: заголовок, первые строки текста, метки. */
export function NoteCard({ note, onOpen }: NoteCardProps) {
  const snippet = noteSnippet(note);
  return (
    <button
      type="button"
      onClick={() => onOpen(note)}
      className="flex min-h-28 flex-col rounded-xl border border-border bg-surface/60 p-4 text-left transition-colors hover:border-ring/50 hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <span className="flex items-center gap-1.5">
        {note.pinned && <Pin size={12} className="shrink-0 text-muted-foreground" aria-label={ru.notes.pin} />}
        <span className="truncate text-sm font-semibold">{displayTitle(note)}</span>
      </span>
      {snippet && <span className="mt-1 line-clamp-2 text-xs text-muted-foreground">{snippet}</span>}
      {note.tags.length > 0 && (
        <span className="mt-auto flex flex-wrap gap-1 pt-2">
          {note.tags.map((tag) => (
            <span key={tag.id} className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              #{tag.name}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}
