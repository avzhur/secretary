import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { PRIORITIES } from '@shared/constants';
import type { DraftKind, ParsedDraft } from '@shared/nlp';
import { toLocalDate } from '@shared/recurrence';
import type { QuickCreateInput } from '@shared/schemas';
import type { Priority } from '@shared/types';
import { DateField, TimeField } from '@/components/ui/dateTime';
import { SimpleSelect, Switch } from '@/components/ui/forms';
import { Dialog } from '@/components/ui/overlays';
import { Badge, Button, Field, Input, Spinner, Textarea } from '@/components/ui/primitives';
import { Segmented } from '@/components/ui/tabs';
import { toMoment } from '@/lib/dates';
import { errorMessage } from '@/lib/notify';
import { useParse, useQuickCreate } from '@/lib/queries';
import { useUiStore } from '@/stores/ui';
import { ru, formatTemplate } from '@/i18n/ru';

interface QuickForm {
  kind: DraftKind;
  title: string;
  /** Дата и время события либо дата на весь день */
  date: string;
  time: string;
  allDay: boolean;
  meeting: boolean;
  durationMinutes: number;
  dueDate: string;
  dueTime: string;
  priority: Priority;
  projectTitle: string;
  tags: string;
  location: string;
  body: string;
}

const KIND_OPTIONS: ReadonlyArray<{ value: DraftKind; label: string }> = [
  { value: 'task', label: ru.quickAdd.kindTask },
  { value: 'event', label: ru.quickAdd.kindEvent },
  { value: 'note', label: ru.quickAdd.kindNote },
];

const PRIORITY_OPTIONS = PRIORITIES.map((item) => ({ value: String(item.value), label: item.label }));

function clock(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function formFromDraft(draft: ParsedDraft): QuickForm {
  const today = toLocalDate(new Date());
  let date = today;
  let time = '09:00';
  let durationMinutes = 60;
  if (draft.kind === 'event') {
    if (draft.allDay && draft.dayDate) {
      date = draft.dayDate;
    } else if (draft.startAt) {
      const start = new Date(draft.startAt);
      if (!Number.isNaN(start.getTime())) {
        date = toLocalDate(start);
        time = clock(start);
        const end = draft.endAt ? new Date(draft.endAt) : null;
        const minutes = end ? Math.round((end.getTime() - start.getTime()) / 60_000) : 60;
        durationMinutes = minutes >= 5 ? minutes : 60;
      }
    }
  }
  return {
    kind: draft.kind,
    title: draft.title,
    date,
    time,
    allDay: draft.kind === 'event' && (draft.allDay || (!draft.startAt && draft.dayDate !== null)),
    meeting: draft.kind === 'event' ? draft.meeting : false,
    durationMinutes,
    dueDate: draft.kind === 'task' ? (draft.dueDate ?? '') : '',
    dueTime: draft.kind === 'task' ? (draft.dueTime ?? '') : '',
    priority: draft.kind === 'task' ? draft.priority : 0,
    projectTitle: draft.projectTitle ?? '',
    tags: draft.tags.join(', '),
    location: draft.location ?? '',
    body: draft.body,
  };
}

function buildInput(form: QuickForm, draft: ParsedDraft): QuickCreateInput {
  const tags = form.tags
    .split(',')
    .map((tag) => tag.trim().replace(/^#+/, ''))
    .filter(Boolean);
  const base: QuickCreateInput = {
    kind: form.kind,
    title: form.title.trim(),
    projectTitle: form.projectTitle.trim() || null,
    tags,
    rrule: draft.rrule ?? undefined,
  };
  if (form.kind === 'note') return { ...base, body: form.body };
  if (form.kind === 'event') {
    const location = form.location.trim() || null;
    if (form.allDay) {
      return {
        ...base,
        allDay: true,
        dayDate: form.date || toLocalDate(new Date()),
        meeting: form.meeting,
        location,
        videoUrl: draft.videoUrl ?? null,
      };
    }
    const start = form.date ? toMoment(form.date, form.time || '09:00') : new Date();
    const end = new Date(start.getTime() + form.durationMinutes * 60_000);
    return {
      ...base,
      allDay: false,
      meeting: form.meeting,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      location,
      videoUrl: draft.videoUrl ?? null,
    };
  }
  return {
    ...base,
    dueDate: form.dueDate || null,
    dueTime: form.dueDate && form.dueTime ? form.dueTime : null,
    priority: form.priority,
    estimateMinutes: draft.estimateMinutes ?? null,
  };
}

/** Диалог быстрого добавления: фраза → разбор на сервере → редактируемый черновик → создание. */
export function QuickAddDialog() {
  const open = useUiStore((state) => state.quickAddOpen);
  const set = useUiStore((state) => state.set);
  return <QuickAddBody key={open ? 'open' : 'closed'} open={open} onOpenChange={(next) => set({ quickAddOpen: next })} />;
}

function QuickAddBody({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const parse = useParse();
  const create = useQuickCreate();
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<ParsedDraft | null>(null);
  const [form, setForm] = useState<QuickForm | null>(null);

  const pending = parse.isPending || create.isPending;
  const patch = (value: Partial<QuickForm>) => setForm((prev) => (prev ? { ...prev, ...value } : prev));

  const submitText = (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    parse.mutate(value, {
      onSuccess: (result) => {
        setDraft(result);
        setForm(formFromDraft(result));
      },
    });
  };

  const submitDraft = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || !form || form.title.trim() === '') return;
    create.mutate(buildInput(form, draft), {
      onSuccess: (result) => {
        toast.success(formatTemplate(ru.quickAdd.created, { title: result.title }));
        onOpenChange(false);
        void navigate(result.url);
      },
    });
  };

  const footer =
    draft && form ? (
      <>
        <Button variant="ghost" className="mr-auto" onClick={() => setDraft(null)} disabled={pending}>
          <ArrowLeft size={16} />
          {ru.quickAdd.back}
        </Button>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
          {ru.common.cancel}
        </Button>
        <Button type="submit" form="quick-add-draft" disabled={pending || form.title.trim() === ''}>
          {create.isPending ? <Spinner /> : <Sparkles size={15} />}
          {create.isPending ? ru.quickAdd.creating : ru.quickAdd.create}
        </Button>
      </>
    ) : (
      <>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={parse.isPending}>
          {ru.common.cancel}
        </Button>
        <Button type="submit" form="quick-add-text" disabled={parse.isPending || text.trim() === ''}>
          {parse.isPending && <Spinner />}
          {parse.isPending ? ru.quickAdd.parsing : ru.quickAdd.parse}
        </Button>
      </>
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
      title={ru.quickAdd.title}
      size="md"
      dismissible={!pending}
      footer={footer}
    >
      {!draft || !form ? (
        <form id="quick-add-text" onSubmit={submitText} className="space-y-3">
          <Input
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={ru.quickAdd.placeholder}
            aria-label={ru.quickAdd.textLabel}
            className="h-11 text-base"
            maxLength={2000}
          />
          <p className="text-xs text-muted-foreground">{ru.quickAdd.hint}</p>
          {parse.isError && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(parse.error)}
            </p>
          )}
        </form>
      ) : (
        <form id="quick-add-draft" onSubmit={submitDraft} className="space-y-4">
          {(draft.recognized.length > 0 || draft.warnings.length > 0) && (
            <div className="space-y-2">
              {draft.recognized.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">{ru.quickAdd.recognized}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {draft.recognized.map((token, index) => (
                      <Badge key={`${token.type}-${index}`} tone="primary">
                        <span className="opacity-70">{ru.quickAdd.kinds[token.type]}:</span> {token.text}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              {draft.warnings.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-medium text-amber-600 dark:text-amber-400">{ru.quickAdd.warnings}</p>
                  <ul className="space-y-0.5 text-xs text-muted-foreground">
                    {draft.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <Field label={ru.quickAdd.kind}>
            <Segmented
              ariaLabel={ru.quickAdd.kind}
              value={form.kind}
              onChange={(kind) => patch({ kind })}
              options={KIND_OPTIONS}
              className="w-full [&>*]:flex-1"
            />
          </Field>

          <Field label={ru.quickAdd.titleLabel} htmlFor="quick-add-title">
            <Input
              id="quick-add-title"
              autoFocus
              value={form.title}
              onChange={(event) => patch({ title: event.target.value })}
              placeholder={ru.quickAdd.titlePlaceholder}
              maxLength={300}
            />
          </Field>

          {form.kind === 'event' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={ru.quickAdd.date} htmlFor="quick-add-date">
                <DateField
                  id="quick-add-date"
                  ariaLabel={ru.quickAdd.date}
                  value={form.date}
                  onChange={(date) => patch({ date })}
                  clearable={false}
                />
              </Field>
              <Field label={ru.quickAdd.time} htmlFor="quick-add-time">
                <TimeField
                  id="quick-add-time"
                  ariaLabel={ru.quickAdd.time}
                  value={form.time}
                  disabled={form.allDay}
                  onChange={(time) => patch({ time })}
                  clearable={false}
                />
              </Field>
              <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
                <div className="flex items-center gap-2.5">
                  <Switch
                    id="quick-add-allday"
                    checked={form.allDay}
                    onCheckedChange={(checked) => patch({ allDay: checked })}
                  />
                  <label htmlFor="quick-add-allday" className="text-sm">
                    {ru.quickAdd.allDay}
                  </label>
                </div>
                <div className="flex items-center gap-2.5">
                  <Switch
                    id="quick-add-meeting"
                    checked={form.meeting}
                    onCheckedChange={(checked) => patch({ meeting: checked })}
                  />
                  <label htmlFor="quick-add-meeting" className="text-sm">
                    {ru.quickAdd.meeting}
                  </label>
                </div>
              </div>
            </div>
          )}

          {form.kind === 'task' && (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={ru.quickAdd.dueDate} htmlFor="quick-add-due-date">
                <DateField
                  id="quick-add-due-date"
                  ariaLabel={ru.quickAdd.dueDate}
                  value={form.dueDate}
                  onChange={(dueDate) => patch(dueDate === '' ? { dueDate, dueTime: '' } : { dueDate })}
                  placeholder={ru.tasks.noDate}
                />
              </Field>
              <Field label={ru.quickAdd.dueTime} htmlFor="quick-add-due-time">
                <TimeField
                  id="quick-add-due-time"
                  ariaLabel={ru.quickAdd.dueTime}
                  value={form.dueTime}
                  disabled={!form.dueDate}
                  onChange={(dueTime) => patch({ dueTime })}
                />
              </Field>
              <Field label={ru.quickAdd.priority}>
                <SimpleSelect
                  aria-label={ru.quickAdd.priority}
                  value={String(form.priority)}
                  onValueChange={(value) => patch({ priority: Number(value) as Priority })}
                  options={PRIORITY_OPTIONS}
                />
              </Field>
            </div>
          )}

          {form.kind === 'note' && (
            <Field label={ru.quickAdd.bodyLabel} htmlFor="quick-add-body">
              <Textarea
                id="quick-add-body"
                value={form.body}
                onChange={(event) => patch({ body: event.target.value })}
                rows={5}
              />
            </Field>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={ru.quickAdd.project} htmlFor="quick-add-project">
              <Input
                id="quick-add-project"
                value={form.projectTitle}
                onChange={(event) => patch({ projectTitle: event.target.value })}
                placeholder={ru.quickAdd.projectPlaceholder}
                maxLength={200}
              />
            </Field>
            <Field label={ru.quickAdd.tags} htmlFor="quick-add-tags">
              <Input
                id="quick-add-tags"
                value={form.tags}
                onChange={(event) => patch({ tags: event.target.value })}
                placeholder={ru.quickAdd.tagsPlaceholder}
              />
            </Field>
            {form.kind === 'event' && (
              <Field label={ru.quickAdd.location} htmlFor="quick-add-location" className="sm:col-span-2">
                <Input
                  id="quick-add-location"
                  value={form.location}
                  onChange={(event) => patch({ location: event.target.value })}
                  maxLength={300}
                />
              </Field>
            )}
          </div>

          {create.isError && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(create.error)}
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
}
