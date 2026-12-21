import { useState } from 'react';
import { Archive, ArchiveRestore, Check, ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { WEEKDAYS_SHORT } from '@shared/constants';
import { toLocalDate } from '@shared/recurrence';
import type { DateString, HabitWithChecks } from '@shared/types';
import { WeekNav } from '@/components/common/WeekNav';
import { HabitDialog } from '@/components/habits/HabitDialog';
import { PageHeader } from '@/components/layout/PageHeader';
import { ConfirmDialog } from '@/components/ui/overlays';
import { Badge, Button, EmptyState, ErrorState, Spinner } from '@/components/ui/primitives';
import { formatDayMonth, noon, weekOf, weekdayIndex } from '@/lib/dates';
import { ru, formatTemplate } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { useDeleteHabit, useHabits, useToggleHabit, useUpdateHabit } from '@/lib/queries';
import { cn } from '@/lib/cn';

/** Неделя привычек: сетка «привычка × 7 дней», серии, цель и архив. */
export function HabitsPage() {
  const [archived, setArchived] = useState(false);
  const [weekStart, setWeekStart] = useState<DateString>(() => toLocalDate(weekOf(new Date())[0]));
  const [dialog, setDialog] = useState<{ open: boolean; habit: HabitWithChecks | null }>({ open: false, habit: null });
  const [pendingDelete, setPendingDelete] = useState<HabitWithChecks | null>(null);

  const habits = useHabits(archived);
  const toggle = useToggleHabit();
  const update = useUpdateHabit();
  const remove = useDeleteHabit();

  const days = weekOf(noon(weekStart));
  const dates = days.map((day) => toLocalDate(day));

  const list = (habits.data ?? []).filter((habit) => (archived ? Boolean(habit.archivedAt) : !habit.archivedAt));

  const setArchivedState = (habit: HabitWithChecks, value: boolean) => {
    update.mutate(
      { id: habit.id, patch: { archived: value } },
      { onSuccess: () => toast.success(value ? ru.habits.archived : ru.habits.unarchived) },
    );
  };

  const openNew = () => setDialog({ open: true, habit: null });

  return (
    <>
      <PageHeader
        title={ru.habits.title}
        subtitle={ru.habits.subtitle}
        actions={
          <>
            <Button variant="ghost" aria-pressed={archived} onClick={() => setArchived(!archived)}>
              <Archive size={16} />
              {archived ? ru.habits.hideArchive : ru.habits.showArchive}
            </Button>
            <Button onClick={openNew}>
              <Plus size={16} />
              {ru.habits.newHabit}
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <WeekNav
          weekStart={weekStart}
          onChange={setWeekStart}
          previousLabel={ru.habits.previousWeek}
          nextLabel={ru.habits.nextWeek}
          thisWeekLabel={ru.habits.thisWeek}
        />
      </div>

      {habits.isPending ? (
        <Spinner className="m-8" />
      ) : habits.isError ? (
        <ErrorState message={ru.common.loadingError} detail={errorMessage(habits.error)} onRetry={() => void habits.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<ListChecks />}
          title={archived ? ru.habits.emptyArchive : ru.habits.empty}
          hint={archived ? undefined : ru.habits.emptyHint}
          action={archived ? undefined : <Button onClick={openNew}>{ru.habits.newHabit}</Button>}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface/40">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="px-4 py-2.5 text-left font-medium">{ru.habits.name}</th>
                {days.map((day, index) => {
                  const date = dates[index];
                  const isToday = date === toLocalDate(new Date());
                  return (
                    <th key={date} className={cn('w-14 px-1 py-2.5 text-center font-medium', isToday && 'text-foreground')}>
                      <span className="block">{WEEKDAYS_SHORT[index]}</span>
                      <span className={cn('block text-[11px]', isToday ? 'text-primary' : 'text-muted-foreground')}>
                        {day.getDate()}
                      </span>
                    </th>
                  );
                })}
                <th className="w-24 px-2 py-2.5 text-center font-medium">{ru.habits.targetShort}</th>
                <th className="w-28 px-2 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {list.map((habit) => {
                const done = habit.checks.filter((date) => dates.includes(date)).length;
                const target = habit.targetPerWeek ?? habit.weekDays.length;
                const readonly = Boolean(habit.archivedAt);
                return (
                  <tr key={habit.id} className="border-b border-border/60 last:border-0">
                    <td className="max-w-64 px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDialog({ open: true, habit })}
                          className="flex min-w-0 items-center gap-2 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {habit.emoji && <span aria-hidden="true">{habit.emoji}</span>}
                          <span className="truncate font-medium">{habit.title}</span>
                        </button>
                        {habit.streak > 0 && (
                          <Badge tone="success" title={formatTemplate(ru.habits.streak, { count: habit.streak })}>
                            {`🔥 ${habit.streak}`}
                          </Badge>
                        )}
                        {readonly && <Badge>{ru.habits.archive}</Badge>}
                      </div>
                    </td>
                    {days.map((day, index) => {
                      const date = dates[index];
                      const scheduled = habit.weekDays.includes(weekdayIndex(day) + 1);
                      const checked = habit.checks.includes(date);
                      const isToday = date === toLocalDate(new Date());
                      return (
                        <td key={date} className="px-1 py-2 text-center">
                          <button
                            type="button"
                            disabled={readonly || toggle.isPending}
                            aria-pressed={checked}
                            aria-label={`${habit.title} — ${formatDayMonth(day)}`}
                            onClick={() => toggle.mutate([habit.id, date, !checked])}
                            className={cn(
                              'mx-auto flex h-7 w-7 items-center justify-center rounded-full border transition-colors disabled:opacity-50',
                              checked
                                ? 'border-primary bg-primary text-primary-foreground'
                                : scheduled
                                  ? 'border-muted-foreground/40 hover:border-primary hover:bg-accent'
                                  : 'border-dashed border-border text-muted-foreground/40',
                              isToday && !checked && 'ring-1 ring-primary/40',
                            )}
                          >
                            {checked ? (
                              <Check size={13} strokeWidth={3} />
                            ) : (
                              <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', scheduled ? 'bg-muted-foreground/30' : 'bg-transparent')} />
                            )}
                          </button>
                        </td>
                      );
                    })}
                    <td className="px-2 py-2.5 text-center text-xs text-muted-foreground">
                      {formatTemplate(ru.habits.weekProgress, { done, target })}
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex items-center justify-end gap-0.5">
                        <Button variant="ghost" size="icon" aria-label={ru.common.edit} title={ru.common.edit} onClick={() => setDialog({ open: true, habit })}>
                          <Pencil size={15} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={readonly ? ru.habits.unarchive : ru.habits.archive}
                          title={readonly ? ru.habits.unarchive : ru.habits.archive}
                          disabled={update.isPending}
                          onClick={() => setArchivedState(habit, !readonly)}
                        >
                          {readonly ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={ru.common.delete}
                          title={ru.common.delete}
                          onClick={() => setPendingDelete(habit)}
                        >
                          <Trash2 size={15} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <HabitDialog
        key={dialog.open ? (dialog.habit?.id ?? 'new') : 'closed'}
        open={dialog.open}
        onOpenChange={(open) => setDialog({ open, habit: open ? dialog.habit : null })}
        habit={dialog.habit}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setPendingDelete(null);
        }}
        title={formatTemplate(ru.habits.deleteConfirm, { title: pendingDelete?.title ?? '' })}
        confirmLabel={ru.common.delete}
        danger
        pending={remove.isPending}
        onConfirm={() => {
          if (!pendingDelete) return;
          remove.mutate(pendingDelete.id, {
            onSuccess: () => {
              toast.success(ru.habits.deleted);
              setPendingDelete(null);
            },
          });
        }}
      />
    </>
  );
}
