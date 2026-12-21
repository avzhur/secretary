import { useId, useState } from 'react';
import { ListChecks, ScrollText, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { EventItem, MeetingMinutes } from '@shared/types';
import { Button, Field, Spinner, Textarea } from '@/components/ui/primitives';
import { ru, formatTemplate } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { useCreateTask, useMinutes } from '@/lib/queries';

interface MeetingMinutesSectionProps {
  event: EventItem;
  /** Проект, в который попадут созданные задачи (выбранный в форме) */
  projectId: string | null;
}

/** «Составить протокол»: LLM превращает заметки встречи в итоги, решения и поручения. */
export function MeetingMinutesSection({ event, projectId }: MeetingMinutesSectionProps) {
  const minutes = useMinutes();
  const createTask = useCreateTask(true);
  const notesId = useId();
  const [notes, setNotes] = useState('');
  const [result, setResult] = useState<MeetingMinutes | null>(null);
  const [created, setCreated] = useState<number[]>([]);

  const compose = () => {
    const text = notes.trim();
    if (text === '' || minutes.isPending) return;
    const participants = event.participants.map((participant) => participant.name.trim()).filter(Boolean);
    minutes.mutate(
      {
        text,
        ...(event.title.trim() !== '' ? { eventTitle: event.title } : {}),
        ...(!event.allDay ? { eventStart: event.startAt } : {}),
        ...(participants.length > 0 ? { participants } : {}),
      },
      {
        onSuccess: (data) => {
          setResult(data);
          setCreated([]);
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };

  const createTasks = async () => {
    if (!result || createTask.isPending) return;
    const pending = result.actionItems.map((_, index) => index).filter((index) => !created.includes(index));
    if (pending.length === 0) return;
    const done: number[] = [];
    try {
      for (const index of pending) {
        const item = result.actionItems[index];
        await createTask.mutateAsync({
          title: item.title,
          ...(item.assignee ? { description: formatTemplate(ru.minutes.assignee, { name: item.assignee }) } : {}),
          ...(item.dueDate ? { dueDate: item.dueDate } : {}),
          ...(projectId ? { projectId } : {}),
        });
        done.push(index);
      }
    } catch (error) {
      toast.error(errorMessage(error));
    }
    if (done.length > 0) {
      setCreated((prev) => [...prev, ...done]);
      toast.success(formatTemplate(ru.minutes.tasksCreated, { count: done.length }));
    }
  };

  const allCreated = Boolean(result) && result!.actionItems.length > 0 && created.length >= result!.actionItems.length;

  return (
    <section aria-label={ru.minutes.section} className="rounded-lg border border-border p-3">
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
        <ScrollText size={14} />
        {ru.minutes.section}
      </h3>
      <Field label={ru.minutes.notesLabel} htmlFor={notesId}>
        <Textarea
          id={notesId}
          rows={3}
          value={notes}
          onChange={(changeEvent) => setNotes(changeEvent.target.value)}
          placeholder={ru.minutes.notesPlaceholder}
          maxLength={60_000}
          disabled={minutes.isPending}
        />
      </Field>
      <Button
        variant="outline"
        size="sm"
        className="mt-2"
        onClick={compose}
        disabled={minutes.isPending || notes.trim() === ''}
      >
        {minutes.isPending ? <Spinner /> : <Sparkles size={14} />}
        {minutes.isPending ? ru.minutes.composing : ru.minutes.compose}
      </Button>
      {minutes.isError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {errorMessage(minutes.error)}
        </p>
      )}

      {result && (
        <div className="mt-4 space-y-3 rounded-lg border border-border bg-surface/60 p-3 text-sm">
          <div>
            <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{ru.minutes.summary}</h4>
            <p className="mt-1 whitespace-pre-wrap">{result.summary}</p>
          </div>
          {result.decisions.length > 0 && (
            <div>
              <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{ru.minutes.decisions}</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {result.decisions.map((decision, index) => (
                  <li key={index}>{decision}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{ru.minutes.actions}</h4>
            {result.actionItems.length === 0 ? (
              <p className="mt-1 text-muted-foreground">{ru.minutes.noActions}</p>
            ) : (
              <ul className="mt-1 space-y-1.5">
                {result.actionItems.map((item, index) => (
                  <li key={index} className="flex items-start justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-1.5">
                    <div className="min-w-0">
                      <p className="break-words font-medium">{item.title}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {item.assignee ? formatTemplate(ru.minutes.assignee, { name: item.assignee }) : ru.minutes.noAssignee}
                        {' · '}
                        {item.dueDate ? formatTemplate(ru.minutes.dueDate, { date: item.dueDate }) : ru.minutes.noDue}
                      </p>
                    </div>
                    {created.includes(index) && <span className="shrink-0 text-xs font-medium text-emerald-600">{ru.minutes.created}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {result.actionItems.length > 0 && (
            <Button size="sm" onClick={() => void createTasks()} disabled={createTask.isPending || allCreated}>
              {createTask.isPending ? <Spinner /> : <ListChecks size={14} />}
              {createTask.isPending ? ru.minutes.creating : allCreated ? ru.minutes.tasksAllCreated : `${ru.minutes.createTasks} (${result.actionItems.length - created.length})`}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
