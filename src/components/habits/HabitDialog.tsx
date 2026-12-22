import { useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import type { HabitCreateInput } from '@shared/schemas';
import type { HabitWithChecks } from '@shared/types';
import { EmojiPickerButton, EmojiPickerPanel } from '@/components/common/EmojiPicker';
import { NumberStepper } from '@/components/ui/dateTime';
import { ChoiceChips } from '@/components/ui/forms';
import { Dialog } from '@/components/ui/overlays';
import { Button, Field, Input, Spinner } from '@/components/ui/primitives';
import { truncateGraphemes } from '@shared/validate';
import { ApiError } from '@/lib/api';
import { DAY_OPTIONS } from '@/lib/dates';
import { ru } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { useCreateHabit, useUpdateHabit } from '@/lib/queries';

interface HabitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Привычка для редактирования; без неё создаётся новая */
  habit?: HabitWithChecks | null;
}

/** Создание и изменение привычки: название, эмодзи, дни недели и цель. */
export function HabitDialog({ open, onOpenChange, habit }: HabitDialogProps) {
  const create = useCreateHabit(true);
  const update = useUpdateHabit(true);
  const [title, setTitle] = useState(habit?.title ?? '');
  const [emoji, setEmoji] = useState(habit?.emoji ?? '');
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [weekDays, setWeekDays] = useState<number[]>(habit?.weekDays ?? [1, 2, 3, 4, 5, 6, 7]);
  const [target, setTarget] = useState(habit?.targetPerWeek ? String(habit.targetPerWeek) : '');

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const fieldErrors = error instanceof ApiError ? error.fieldErrors : {};
  const titleError = fieldErrors.title ?? (title.trim() === '' ? ru.habits.titleError : undefined);
  const weekDaysError = weekDays.length === 0 ? ru.habits.weekDaysError : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() === '' || weekDays.length === 0) return;
    const input: HabitCreateInput = {
      title: title.trim(),
      emoji: emoji.trim() || null,
      weekDays,
      targetPerWeek: target === '' ? null : Number(target),
    };
    if (habit) {
      update.mutate(
        { id: habit.id, patch: input },
        {
          onSuccess: () => {
            toast.success(ru.habits.updated);
            onOpenChange(false);
          },
        },
      );
      return;
    }
    create.mutate(input, {
      onSuccess: () => {
        toast.success(ru.habits.created);
        onOpenChange(false);
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
      title={habit ? ru.habits.editHabit : ru.habits.newHabit}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            {ru.common.cancel}
          </Button>
          <Button type="submit" form="habit-form" disabled={pending || title.trim() === '' || weekDays.length === 0}>
            {pending && <Spinner />}
            {habit ? ru.common.save : ru.common.create}
          </Button>
        </>
      }
    >
      <form id="habit-form" onSubmit={submit} className="space-y-4">
        <div className="flex items-start gap-3">
          <Field label={ru.habits.emoji} error={fieldErrors.emoji} className="w-28 shrink-0">
            <div className="flex gap-1.5">
              <Input
                aria-label={ru.habits.emoji}
                value={emoji}
                onChange={(event) => setEmoji(truncateGraphemes(event.target.value, 8))}
                placeholder={ru.habits.emojiPlaceholder}
                className="min-w-0 flex-1 px-2 text-center text-xl leading-none placeholder:opacity-100"
              />
              <EmojiPickerButton open={emojiPickerOpen} onToggle={() => setEmojiPickerOpen((open) => !open)} />
            </div>
          </Field>
          <Field label={ru.habits.name} error={titleError} className="min-w-0 flex-1">
            <Input
              autoFocus
              aria-label={ru.habits.name}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={ru.habits.namePlaceholder}
              maxLength={200}
            />
          </Field>
        </div>
        {emojiPickerOpen && (
          <EmojiPickerPanel value={emoji} onSelect={setEmoji} onClose={() => setEmojiPickerOpen(false)} />
        )}
        <Field label={ru.habits.weekDays} hint={weekDaysError ? undefined : ru.habits.weekDaysHint} error={weekDaysError}>
          <ChoiceChips
            ariaLabel={ru.habits.weekDays}
            options={DAY_OPTIONS}
            value={weekDays}
            onChange={setWeekDays}
            invalid={Boolean(weekDaysError)}
          />
        </Field>
        <Field label={ru.habits.target} hint={ru.habits.targetHint} error={fieldErrors.targetPerWeek}>
          <NumberStepper
            ariaLabel={ru.habits.target}
            value={target}
            onChange={setTarget}
            min={1}
            max={7}
            placeholder={ru.habits.targetPlaceholder}
            className="w-32"
          />
        </Field>
        {error && !fieldErrors.title && !fieldErrors.weekDays && !fieldErrors.targetPerWeek && (
          <p role="alert" className="text-xs text-destructive">
            {errorMessage(error)}
          </p>
        )}
      </form>
    </Dialog>
  );
}
