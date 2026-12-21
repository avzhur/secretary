import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Bot, Check, ExternalLink, History, Plus, Send, Settings, Square, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { ToolCallRecord } from '@shared/types';
import { MarkdownView } from '@/components/common/MarkdownView';
import { ConfirmDialog } from '@/components/ui/overlays';
import { Button, Spinner } from '@/components/ui/primitives';
import { ru, formatTemplate } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { assistantApi } from '@/lib/endpoints';
import { errorMessage } from '@/lib/notify';
import {
  keys,
  useAssistantThread,
  useAssistantThreads,
  useCreateAssistantThread,
  useDeleteAssistantThread,
  useSettings,
} from '@/lib/queries';
import { useUiStore } from '@/stores/ui';

interface LiveTurn {
  userText: string;
  content: string;
  tools: ToolCallRecord[];
  streaming: boolean;
  error: string | null;
}

/** Локальные провайдеры и адреса на этом компьютере работают без ключа API. */
function isLocalLlm(llm: { provider: string; baseUrl: string }): boolean {
  if (llm.provider === 'ollama' || llm.provider === 'lmstudio') return true;
  try {
    const host = new URL(llm.baseUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function ToolCard({ call, onOpen }: { call: ToolCallRecord; onOpen: (href: string) => void }) {
  return (
    <div
      className={cn(
        'rounded-lg border px-3 py-2 text-xs',
        call.ok ? 'border-border bg-surface/70' : 'border-destructive/40 bg-destructive/5 text-destructive',
      )}
    >
      <p className="flex items-start gap-1.5">
        {call.ok ? <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" /> : <X size={14} className="mt-0.5 shrink-0" />}
        <span className="min-w-0 break-words">{call.summary || call.name}</span>
      </p>
      {call.links.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
          {call.links.map((link) => (
            <button
              key={`${link.href}:${link.label}`}
              type="button"
              onClick={() => onOpen(link.href)}
              className="inline-flex items-center gap-1 rounded text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {link.label}
              <ExternalLink size={12} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageBubble({
  role,
  content,
  tools,
  error,
  pending,
  onOpen,
}: {
  role: 'user' | 'assistant';
  content: string;
  tools: ToolCallRecord[];
  error: string | null;
  pending?: boolean;
  onOpen: (href: string) => void;
}) {
  if (role === 'user') {
    return (
      <div className="flex justify-end">
        <p className="max-w-[92%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground">
          {content}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      {(content !== '' || pending) && (
        <div className="rounded-2xl rounded-bl-sm border border-border bg-background px-3.5 py-2">
          {content !== '' ? (
            <MarkdownView markdown={content} />
          ) : (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner />
              {ru.assistant.thinking}
            </span>
          )}
        </div>
      )}
      {tools.length > 0 && (
        <div className="space-y-1.5" aria-label={ru.assistant.actions}>
          {tools.map((call) => (
            <ToolCard key={call.id} call={call} onOpen={onOpen} />
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Боковая панель ассистента: диалоги, потоковый ответ и карточки выполненных действий. */
export function AssistantPanel() {
  const open = useUiStore((state) => state.assistantOpen);
  const set = useUiStore((state) => state.set);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const threads = useAssistantThreads();
  const settings = useSettings();
  const createThread = useCreateAssistantThread();
  const deleteThread = useDeleteAssistantThread();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showThreads, setShowThreads] = useState(false);
  const [input, setInput] = useState('');
  const [live, setLive] = useState<LiveTurn | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const list = threads.data ?? [];
  const activeId = list.some((thread) => thread.id === selectedId) ? selectedId : (list[0]?.id ?? null);
  const thread = useAssistantThread(activeId);
  const messages = thread.data?.messages ?? [];
  const streaming = Boolean(live?.streaming);

  const llm = settings.data?.llm;
  const ready = Boolean(
    llm && llm.baseUrl.trim() !== '' && llm.model.trim() !== '' && (isLocalLlm(llm) || llm.hasApiKey),
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !showThreads && !deleteId) {
        event.preventDefault();
        set({ assistantOpen: false });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, showThreads, deleteId, set]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, activeId, messages.length, live?.content, live?.tools.length]);

  if (!open) return null;

  const closePanel = () => set({ assistantOpen: false });

  const openLink = (href: string) => {
    if (href.startsWith('/')) {
      closePanel();
      void navigate(href);
    } else {
      window.open(href, '_blank', 'noopener,noreferrer');
    }
  };

  const selectThread = (id: string) => {
    if (streaming) return;
    setSelectedId(id);
    setLive(null);
    setShowThreads(false);
  };

  const startNewThread = () => {
    if (streaming || createThread.isPending) return;
    createThread.mutate(undefined, {
      onSuccess: (created) => {
        setSelectedId(created.id);
        setLive(null);
        setShowThreads(false);
      },
      onError: (error) => toast.error(errorMessage(error)),
    });
  };

  const removeThread = () => {
    if (!deleteId) return;
    deleteThread.mutate(deleteId, {
      onSuccess: () => {
        toast(ru.assistant.deleted);
        if (selectedId === deleteId) setSelectedId(null);
        setLive(null);
        setDeleteId(null);
      },
      onError: (error) => toast.error(errorMessage(error)),
    });
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  const sendMessage = async () => {
    const text = input.trim();
    if (text === '' || streaming || !ready || createThread.isPending) return;
    setInput('');

    let threadId = activeId;
    if (!threadId) {
      try {
        const created = await createThread.mutateAsync(undefined);
        threadId = created.id;
        setSelectedId(created.id);
      } catch (error) {
        toast.error(errorMessage(error));
        return;
      }
    }

    setLive({ userText: text, content: '', tools: [], streaming: true, error: null });
    const controller = new AbortController();
    abortRef.current = controller;
    const flags = { savedError: false };
    let thrown = false;

    try {
      await assistantApi.send(
        threadId,
        text,
        {
          onDelta: (chunk) => setLive((prev) => (prev ? { ...prev, content: prev.content + chunk } : prev)),
          onTool: (call) => setLive((prev) => (prev ? { ...prev, tools: [...prev.tools, call] } : prev)),
          onError: (error) => {
            flags.savedError = true;
            setLive((prev) => (prev ? { ...prev, error, streaming: false } : prev));
          },
          onDone: () => setLive((prev) => (prev ? { ...prev, streaming: false } : prev)),
        },
        controller.signal,
      );
    } catch (error) {
      thrown = true;
      const message = errorMessage(error);
      setLive((prev) => (prev ? { ...prev, error: message, streaming: false } : prev));
    }

    abortRef.current = null;
    const aborted = controller.signal.aborted;
    // При отмене сервер сохраняет частичный ответ — даём ему мгновение завершить запись
    if (aborted) await new Promise((resolve) => setTimeout(resolve, 300));
    if (threadId) await queryClient.invalidateQueries({ queryKey: keys.assistantThread(threadId) });
    void queryClient.invalidateQueries({ queryKey: keys.assistantThreads });

    if (aborted) {
      setLive(null);
      toast(ru.assistant.stopped);
    } else if (!thrown || flags.savedError) {
      // Ответ (в том числе с ошибкой модели) уже сохранён на сервере и пришёл из истории
      setLive(null);
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const pendingDelete = list.find((item) => item.id === deleteId);

  return (
    <>
      <aside
        aria-label={ru.assistant.title}
        className="fixed top-0 right-0 z-30 flex h-dvh w-full max-w-md flex-col border-l border-border bg-background shadow-2xl sm:w-[420px]"
      >
        <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
            <Bot size={16} />
          </span>
          <h2 className="min-w-0 flex-1 truncate px-2 text-sm font-semibold">{ru.assistant.title}</h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label={ru.assistant.newThread}
            title={`${ru.assistant.newThread} (${ru.assistant.shortcut})`}
            onClick={startNewThread}
            disabled={streaming || createThread.isPending}
          >
            <Plus size={18} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={ru.assistant.threads}
            aria-expanded={showThreads}
            title={ru.assistant.threads}
            onClick={() => setShowThreads((prev) => !prev)}
            disabled={list.length === 0}
          >
            <History size={18} />
          </Button>
          <Button variant="ghost" size="icon" aria-label={ru.common.close} title={ru.common.close} onClick={closePanel}>
            <X size={18} />
          </Button>
        </header>

        {showThreads && list.length > 0 && (
          <div className="max-h-56 shrink-0 overflow-y-auto border-b border-border bg-surface/60 p-2">
            <ul className="space-y-0.5">
              {list.map((item) => (
                <li key={item.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => selectThread(item.id)}
                    disabled={streaming}
                    className={cn(
                      'min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-50',
                      item.id === activeId && 'bg-muted font-medium',
                    )}
                  >
                    {item.title.trim() || ru.assistant.newThread}
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${ru.assistant.deleteThread}: ${item.title.trim() || ru.assistant.newThread}`}
                    onClick={() => setDeleteId(item.id)}
                    disabled={streaming}
                  >
                    <Trash2 size={14} />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {settings.isPending ? (
            <Spinner className="m-8" />
          ) : settings.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(settings.error)}
            </p>
          ) : !ready ? (
            <div className="rounded-xl border border-border bg-surface/60 p-4">
              <h3 className="text-sm font-semibold">{ru.assistant.notConfiguredTitle}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{ru.assistant.notConfiguredBody}</p>
              <Button
                className="mt-3"
                variant="outline"
                onClick={() => {
                  closePanel();
                  void navigate('/settings');
                }}
              >
                <Settings size={15} />
                {ru.assistant.openSettings}
              </Button>
            </div>
          ) : (
            <>
              {threads.isPending && activeId === null && !live ? (
                <Spinner className="m-8" />
              ) : thread.isPending && activeId !== null && !live ? (
                <Spinner className="m-8" />
              ) : thread.isError && !live ? (
                <p role="alert" className="text-sm text-destructive">
                  {errorMessage(thread.error)}
                </p>
              ) : messages.length === 0 && !live ? (
                <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                  {ru.assistant.empty}
                </p>
              ) : (
                <>
                  {messages.map((message) => (
                    <MessageBubble
                      key={message.id}
                      role={message.role}
                      content={message.content}
                      tools={message.toolCalls}
                      error={message.error}
                      onOpen={openLink}
                    />
                  ))}
                  {live && (
                    <>
                      <MessageBubble role="user" content={live.userText} tools={[]} error={null} onOpen={openLink} />
                      {live.error && live.content === '' && live.tools.length === 0 && !live.streaming ? (
                        <MessageBubble role="assistant" content="" tools={[]} error={live.error} onOpen={openLink} />
                      ) : (
                        <MessageBubble
                          role="assistant"
                          content={live.content}
                          tools={live.tools}
                          error={live.error}
                          pending={live.streaming}
                          onOpen={openLink}
                        />
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {ready && (
          <form
            className="shrink-0 border-t border-border p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void sendMessage();
            }}
          >
            <div className="flex items-end gap-2">
              <textarea
                aria-label={ru.assistant.placeholder}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder={ru.assistant.placeholder}
                title={ru.assistant.placeholderHint}
                rows={2}
                maxLength={8000}
                disabled={streaming}
                className="min-h-10 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
              />
              {streaming ? (
                <Button type="button" variant="outline" onClick={stop} aria-label={ru.assistant.stop} title={ru.assistant.stop}>
                  <Square size={15} />
                  {ru.assistant.stop}
                </Button>
              ) : (
                <Button type="submit" disabled={input.trim() === '' || createThread.isPending} aria-label={ru.assistant.send}>
                  <Send size={15} />
                </Button>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">{ru.assistant.placeholderHint}</p>
          </form>
        )}
      </aside>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteId(null);
        }}
        title={formatTemplate(ru.assistant.deleteConfirm, { title: pendingDelete?.title.trim() || ru.assistant.newThread })}
        confirmLabel={ru.common.delete}
        danger
        pending={deleteThread.isPending}
        onConfirm={removeThread}
      />
    </>
  );
}
