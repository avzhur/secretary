import { useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import type { HabitCreateInput } from '@shared/schemas';
import type { HabitWithChecks } from '@shared/types';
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
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3">
          <Field label={ru.habits.emoji} error={fieldErrors.emoji}>
            <Input
              aria-label={ru.habits.emoji}
              value={emoji}
              onChange={(event) => setEmoji(truncateGraphemes(event.target.value, 8))}
              placeholder={ru.habits.emojiPlaceholder}
              className="text-center text-xl leading-none placeholder:opacity-100"
            />
          </Field>
          <Field label={ru.habits.name} error={titleError}>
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
          <Input
            aria-label={ru.habits.target}
            type="number"
            min={1}
            max={7}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            placeholder={ru.habits.targetPlaceholder}
            className="w-28"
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
