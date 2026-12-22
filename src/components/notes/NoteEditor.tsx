import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bold, Code, Columns2, Eye, Heading2, Italic, Link2, List, ListChecks, Pencil, Pin, Plus, Quote, Trash2, X, type LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { NoteUpdateInput } from '@shared/schemas';
import type { LinkInfo, Note } from '@shared/types';
import { MarkdownView } from '@/components/common/MarkdownView';
import { TagInput } from '@/components/common/TagInput';
import { SimpleSelect, Switch } from '@/components/ui/forms';
import { ConfirmDialog } from '@/components/ui/overlays';
import { Button, ErrorState, Spinner, Textarea } from '@/components/ui/primitives';
import { Segmented } from '@/components/ui/tabs';
import { notesApi } from '@/lib/endpoints';
import { formatDateTime } from '@/lib/dates';
import { applyMarkdown, caretCoords, wikilinkQuery, type MarkdownTool } from '@/lib/markdownTools';
import { displayTitle, noteSnippet } from '@/lib/notes';
import { ru, formatTemplate } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { useCreateNote, useDeleteNote, useLinks, useNote, useNoteToTasks, useProjects, useRemoveLink, useTags, useUpdateNote } from '@/lib/queries';
import { cn } from '@/lib/cn';

type NoteMode = 'edit' | 'split' | 'view';

const MODES: ReadonlyArray<{ value: NoteMode; label: string; icon: LucideIcon }> = [
  { value: 'edit', label: ru.notes.modeEdit, icon: Pencil },
  { value: 'split', label: ru.notes.modeSplit, icon: Columns2 },
  { value: 'view', label: ru.notes.modeView, icon: Eye },
];

const TOOLBAR: ReadonlyArray<{ tool: MarkdownTool; label: string; icon: LucideIcon }> = [
  { tool: 'bold', label: ru.notes.toolbar.bold, icon: Bold },
  { tool: 'italic', label: ru.notes.toolbar.italic, icon: Italic },
  { tool: 'heading', label: ru.notes.toolbar.heading, icon: Heading2 },
  { tool: 'list', label: ru.notes.toolbar.list, icon: List },
  { tool: 'quote', label: ru.notes.toolbar.quote, icon: Quote },
  { tool: 'code', label: ru.notes.toolbar.code, icon: Code },
  { tool: 'link', label: ru.notes.toolbar.link, icon: Link2 },
];

const NO_PROJECT = '__none';
const SAVE_DELAY_MS = 600;
const LINK_TYPE_LABEL: Record<LinkInfo['type'], string> = {
  task: ru.notes.task,
  event: ru.notes.event,
  project: ru.notes.project,
  note: ru.notes.note,
};

interface Suggestion {
  from: number;
  query: string;
  top: number;
  left: number;
}

interface NoteEditorProps {
  id?: string;
  /** Новая заметка: текст хранится локально до нажатия «Создать» */
  draft?: boolean;
  /** Все заметки — для подсказок [[ссылок]] */
  allNotes: ReadonlyArray<Note>;
  onOpenNote: (id: string) => void;
  onCreated?: (note: Note) => void;
  onCancel?: () => void;
}

/** Редактор заметки: автосохранение, панель инструментов, подсказки [[ссылок]], обратные ссылки. */
export function NoteEditor({ id, draft = false, allNotes, onOpenNote, onCreated, onCancel }: NoteEditorProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const activeId = draft ? undefined : id;
  const detail = useNote(activeId);
  const links = useLinks(activeId ? { type: 'note', id: activeId } : null);
  const projects = useProjects();
  const tags = useTags();
  const update = useUpdateNote(true);
  const remove = useDeleteNote();
  const unlink = useRemoveLink();
  const toTasks = useNoteToTasks(true);
  const createNote = useCreateNote();
  const submitDraft = useCreateNote(true);

  const editorRef = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef({ title: '', body: '', dirty: false });

  const [mode, setMode] = useState<NoteMode>('edit');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [shownFor, setShownFor] = useState('');
  const [dirty, setDirty] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // null — «по умолчанию»: без проекта заметка попадает во входящие, как задача
  const [draftInbox, setDraftInbox] = useState<boolean | null>(null);
  const [draftProjectId, setDraftProjectId] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<Suggestion | null>(null);
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    latest.current = { title, body, dirty };
  });

  // При уходе со страницы несохранённый текст отправляется напрямую — компонент уже размонтирован
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      const state = latest.current;
      if (activeId && state.dirty) {
        notesApi
          .update(activeId, { title: state.title, body: state.body })
          .then(() => queryClient.invalidateQueries({ queryKey: ['notes'] }))
          .catch(() => undefined);
      }
    },
    [activeId, queryClient],
  );

  const note = detail.data?.note;
  const key = note ? `${note.id}:${note.updatedAt}` : '';
  // Заметка пришла с сервера или изменилась извне — показываем её текст, пока нет правки
  if (note && key !== shownFor && !dirty) {
    setShownFor(key);
    setTitle(note.title);
    setBody(note.body);
  }

  const save = (nextTitle: string, nextBody: string) => {
    window.clearTimeout(timer.current);
    setDirty(false);
    if (!activeId) return;
    update.mutate({ id: activeId, patch: { title: nextTitle, body: nextBody } });
  };

  const edit = (nextTitle: string, nextBody: string) => {
    setTitle(nextTitle);
    setBody(nextBody);
    if (draft) return;
    setDirty(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save(nextTitle, nextBody), SAVE_DELAY_MS);
  };

  const flush = () => {
    if (!draft && dirty) save(title, body);
  };

  const patch = (value: NoteUpdateInput) => {
    if (!activeId) return;
    update.mutate({ id: activeId, patch: value });
  };

  const convertToTasks = async () => {
    if (!activeId || toTasks.isPending) return;
    if (dirty) {
      window.clearTimeout(timer.current);
      try {
        await update.mutateAsync({ id: activeId, patch: { title, body } });
        setDirty(false);
      } catch {
        return;
      }
    }
    toTasks.mutate(activeId, {
      onSuccess: (result) => {
        if (result.created.length > 0) {
          toast.success(
            result.skipped > 0
              ? formatTemplate(ru.notes.tasksCreatedSkipped, { created: result.created.length, skipped: result.skipped })
              : formatTemplate(ru.notes.tasksCreated, { count: result.created.length }),
          );
        } else {
          toast.info(ru.notes.tasksAllLinked);
        }
      },
    });
  };

  const openLink = (link: LinkInfo) => {
    if (link.type === 'task') navigate(`/tasks?open=${link.id}`);
    else if (link.type === 'project') navigate(`/projects/${link.id}`);
    else if (link.type === 'note') onOpenNote(link.id);
  };

  const saveDraft = () => {
    const inbox = draftInbox ?? draftProjectId === null;
    submitDraft.mutate(
      { title: title.trim(), body, projectId: draftProjectId, inbox },
      { onSuccess: (created) => onCreated?.(created) },
    );
  };

  const runTool = (tool: MarkdownTool) => {
    const textarea = editorRef.current;
    if (!textarea) return;
    const result = applyMarkdown(textarea, tool);
    edit(title, result.value);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(result.start, result.end);
    });
  };

  const onBodyChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const next = event.target.value;
    edit(title, next);
    const found = wikilinkQuery(next, event.target.selectionStart);
    if (found) {
      const coords = caretCoords(event.target, event.target.selectionStart);
      setSuggest({ from: found.from, query: found.query, top: coords.top, left: coords.left });
      setCursor(0);
    } else {
      setSuggest(null);
    }
  };

  const needle = suggest ? suggest.query.trim().toLowerCase() : '';
  const matches = suggest
    ? allNotes.filter((other) => other.id !== activeId && displayTitle(other).toLowerCase().includes(needle)).slice(0, 6)
    : [];

  /** Вставляет [[Заголовок]] вместо начатой ссылки и ставит курсор после неё. */
  const insertLink = (target: string) => {
    const textarea = editorRef.current;
    const caret = textarea ? textarea.selectionStart : body.length;
    const from = suggest?.from ?? caret;
    const link = `[[${target}]]`;
    setSuggest(null);
    edit(title, `${body.slice(0, from)}${link}${body.slice(caret)}`);
    if (textarea) {
      requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(from + link.length, from + link.length);
      });
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
      const tool: MarkdownTool | null = event.key.toLowerCase() === 'b' ? 'bold' : event.key.toLowerCase() === 'i' ? 'italic' : null;
      if (tool) {
        event.preventDefault();
        runTool(tool);
      }
      return;
    }
    if (!suggest) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setCursor((index) => (event.key === 'ArrowDown' ? Math.min(index + 1, matches.length - 1) : Math.max(index - 1, 0)));
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      const chosen = matches[cursor];
      if (chosen) insertLink(displayTitle(chosen));
      else if (needle !== '') {
        // Заметки с таким названием нет — создаём её, чтобы ссылка не вела в пустоту
        insertLink(suggest.query.trim());
        createNote.mutate({ title: suggest.query.trim(), body: '' });
      }
    } else if (event.key === 'Escape') {
      setSuggest(null);
    }
  };

  const openByTitle = (target: string) => {
    const found = allNotes.find((other) => other.id !== activeId && displayTitle(other).toLowerCase() === target.toLowerCase());
    if (found) onOpenNote(found.id);
    else setMissing(target);
  };

  if (!draft && detail.isPending) return <Spinner className="m-8" />;
  if (!draft && (detail.isError || !note)) {
    return <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} className="m-8" />;
  }

  const backlinks = detail.data?.backlinks ?? [];
  const error = update.error ?? remove.error ?? createNote.error ?? submitDraft.error ?? toTasks.error;
  const showEditor = mode !== 'view';
  const showPreview = mode !== 'edit';
  const canCreate = title.trim() !== '' || body.trim() !== '';

  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-border bg-surface/40">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <span className="flex min-w-28 flex-1 items-center gap-2 text-xs text-muted-foreground">
          {draft ? (
            ru.notes.newNote
          ) : (
            <>
              {dirty && <Spinner className="h-3.5 w-3.5" />}
              {dirty ? ru.notes.saving : note ? formatDateTime(note.updatedAt) : ''}
            </>
          )}
        </span>
        {!draft && note && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={note.pinned ? ru.notes.unpin : ru.notes.pin}
            aria-pressed={note.pinned}
            onClick={() => patch({ pinned: !note.pinned })}
          >
            <Pin size={16} className={note.pinned ? 'text-primary' : undefined} />
          </Button>
        )}
        <Segmented ariaLabel={ru.notes.modeLabel} value={mode} onChange={setMode} options={MODES} />
        {!draft && note && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void convertToTasks()}
            disabled={toTasks.isPending || update.isPending}
            title={ru.notes.toTasksTooltip}
            aria-label={ru.notes.toTasksTooltip}
          >
            {toTasks.isPending ? <Spinner className="h-3.5 w-3.5" /> : <ListChecks size={15} className="shrink-0" />}
            {ru.notes.toTasks}
          </Button>
        )}
        {draft ? (
          <>
            <Button variant="outline" size="sm" onClick={onCancel} disabled={submitDraft.isPending}>
              {ru.common.cancel}
            </Button>
            <Button size="sm" onClick={saveDraft} disabled={submitDraft.isPending || !canCreate}>
              {submitDraft.isPending && <Spinner className="h-3.5 w-3.5" />}
              {ru.common.create}
            </Button>
          </>
        ) : (
          <Button variant="ghost" size="icon-sm" aria-label={ru.common.delete} className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={16} />
          </Button>
        )}
      </header>

      <div className="space-y-3 px-4 pt-3">
        <input
          value={title}
          onChange={(event) => edit(event.target.value, body)}
          onBlur={flush}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              editorRef.current?.focus();
            }
          }}
          placeholder={note ? displayTitle(note) : ru.notes.titlePlaceholder}
          aria-label={ru.notes.titlePlaceholder}
          maxLength={300}
          className="w-full bg-transparent text-xl font-semibold outline-none placeholder:text-muted-foreground"
        />
        {(draft || note) && (
          <div className="flex flex-wrap items-center gap-2">
            <SimpleSelect
              aria-label={ru.events.project}
              value={draft ? draftProjectId ?? NO_PROJECT : note?.projectId ?? NO_PROJECT}
              onValueChange={(value) => {
                const projectId = value === NO_PROJECT ? null : value;
                if (draft) {
                  setDraftProjectId(projectId);
                } else {
                  patch({ projectId });
                }
              }}
              options={[
                { value: NO_PROJECT, label: ru.events.noProject },
                ...(projects.data ?? []).map((project) => ({ value: project.id, label: project.title })),
              ]}
              className="w-48"
            />
            {!draft && note && (
              <div className="min-w-48 flex-1">
                <TagInput
                  value={note.tags.map((tag) => tag.name)}
                  onChange={(names) => patch({ tags: names })}
                  suggestions={(tags.data ?? []).map((tag) => tag.name)}
                  placeholder={ru.tasks.tagsPlaceholder}
                />
              </div>
            )}
          </div>
        )}
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface/60 px-3 py-2">
          <div className="min-w-0">
            <p className="text-sm font-medium">{ru.notes.inboxLabel}</p>
            <p className="text-xs text-muted-foreground">{ru.notes.inboxHint}</p>
          </div>
          <Switch
            aria-label={ru.notes.inboxLabel}
            checked={draft ? draftInbox ?? draftProjectId === null : Boolean(note?.inbox)}
            onCheckedChange={(checked) => {
              if (draft) setDraftInbox(checked);
              else patch({ inbox: checked });
            }}
          />
        </div>
      </div>

      {showEditor && (
        <div className="mt-3 flex flex-wrap items-center gap-0.5 border-y border-border px-3 py-1.5" role="toolbar" aria-label={ru.notes.modeEdit}>
          {TOOLBAR.map((item) => (
            <button
              key={item.tool}
              type="button"
              title={item.label}
              aria-label={item.label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runTool(item.tool)}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <item.icon size={16} />
            </button>
          ))}
        </div>
      )}

      <div className={cn('flex-1', mode === 'split' && 'lg:grid lg:grid-cols-2')}>
        {showEditor && (
          <div className="relative">
            <Textarea
              ref={editorRef}
              value={body}
              onChange={onBodyChange}
              onKeyDown={onKeyDown}
              onBlur={() => {
                flush();
                setSuggest(null);
              }}
              placeholder={ru.notes.bodyPlaceholder}
              aria-label={ru.notes.bodyPlaceholder}
              spellCheck={false}
              className="h-full min-h-[22rem] resize-none rounded-none border-0 bg-transparent px-4 py-3 text-[15px] leading-7 focus:border-transparent focus:ring-0"
            />
            {suggest && (
              <ul
                role="listbox"
                aria-label={ru.notes.linkHint}
                style={{ top: suggest.top + 24, left: Math.max(8, suggest.left) }}
                onMouseDown={(event) => event.preventDefault()}
                className="absolute z-20 max-h-56 w-72 overflow-y-auto rounded-lg border border-border bg-background p-1 shadow-lg animate-pop-in"
              >
                {matches.length === 0 && (
                  <li className="px-2 py-1.5 text-xs text-muted-foreground">{ru.notes.noMatches}</li>
                )}
                {matches.map((other, index) => (
                  <li key={other.id} role="option" aria-selected={index === cursor}>
                    <button
                      type="button"
                      onClick={() => insertLink(displayTitle(other))}
                      onMouseEnter={() => setCursor(index)}
                      className={cn(
                        'block w-full truncate rounded-md px-2 py-1.5 text-left text-sm',
                        index === cursor ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
                      )}
                    >
                      {displayTitle(other)}
                    </button>
                  </li>
                ))}
                {needle !== '' && (
                  <li className="border-t border-border pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        insertLink(suggest.query.trim());
                        createNote.mutate({ title: suggest.query.trim(), body: '' });
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-primary hover:bg-muted"
                    >
                      <Plus size={14} className="shrink-0" />
                      <span className="truncate">{formatTemplate(ru.notes.createdLink, { title: suggest.query.trim() })}</span>
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>
        )}
        {showPreview && (
          <div className={cn('p-4', showEditor && 'border-t border-border lg:border-l lg:border-t-0')}>
            {body.trim() === '' ? (
              <p className="text-sm text-muted-foreground">{ru.notes.placeholderNote}</p>
            ) : (
              <MarkdownView markdown={body} onNoteLink={openByTitle} />
            )}
          </div>
        )}
      </div>

      {!draft && note && (
        <footer className="grid gap-4 border-t border-border px-4 py-3 sm:grid-cols-2">
          <section aria-label={ru.notes.backlinks}>
            <h2 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{ru.notes.backlinks}</h2>
            {backlinks.length === 0 ? (
              <p className="text-xs text-muted-foreground">{ru.notes.backlinksEmpty}</p>
            ) : (
              <ul className="space-y-0.5">
                {backlinks.map((other) => (
                  <li key={other.id}>
                    <button
                      type="button"
                      onClick={() => onOpenNote(other.id)}
                      className="block w-full truncate rounded-md px-2 py-1 text-left text-sm hover:bg-muted"
                      title={noteSnippet(other, 100)}
                    >
                      {displayTitle(other)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label={ru.notes.links}>
            <h2 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{ru.notes.links}</h2>
            {links.data && links.data.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5">
                {links.data.map((link) => (
                  <li key={`${link.type}-${link.id}`} className="inline-flex items-center gap-1 rounded-md border border-border py-0.5 pl-2 pr-1 text-xs">
                    <span className="text-muted-foreground">{LINK_TYPE_LABEL[link.type]}</span>
                    {['task', 'project', 'note'].includes(link.type) ? (
                      <button
                        type="button"
                        onClick={() => openLink(link)}
                        className="max-w-48 truncate rounded text-left hover:underline"
                        title={link.title}
                      >
                        {link.title}
                      </button>
                    ) : (
                      <span className="max-w-48 truncate">{link.title}</span>
                    )}
                    <button
                      type="button"
                      aria-label={`${ru.notes.deleteLink}: ${link.title}`}
                      onClick={() => activeId && unlink.mutate([{ type: 'note', id: activeId }, { type: link.type, id: link.id }])}
                      className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">{ru.notes.linksEmpty}</p>
            )}
          </section>
        </footer>
      )}

      {error !== null && (
        <p role="alert" className="px-4 pb-3 text-sm text-destructive">
          {errorMessage(error)}
        </p>
      )}

      {!draft && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={ru.notes.deleteConfirm}
          confirmLabel={ru.common.delete}
          danger
          pending={remove.isPending}
          onConfirm={() =>
            activeId &&
            remove.mutate(activeId, {
              onSuccess: () => {
                setConfirmDelete(false);
                window.clearTimeout(timer.current);
                onOpenNote('');
              },
            })
          }
        />
      )}
      <ConfirmDialog
        open={missing !== null}
        onOpenChange={(open) => {
          if (!open) setMissing(null);
        }}
        title={formatTemplate(ru.notes.createMissing, { title: missing ?? '' })}
        confirmLabel={ru.common.create}
        pending={createNote.isPending}
        onConfirm={() =>
          createNote.mutate({ title: missing ?? '', body: '' }, {
            onSuccess: (created) => {
              setMissing(null);
              onOpenNote(created.id);
            },
          })
        }
      />
    </div>
  );
}
