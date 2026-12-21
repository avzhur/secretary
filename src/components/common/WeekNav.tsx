import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toLocalDate } from '@shared/recurrence';
import type { DateString } from '@shared/types';
import { Button } from '@/components/ui/primitives';
import { formatDayMonth, noon, shiftDays, weekOf } from '@/lib/dates';

interface WeekNavProps {
  weekStart: DateString;
  onChange: (weekStart: DateString) => void;
  previousLabel: string;
  nextLabel: string;
  thisWeekLabel: string;
}

/** Переключатель недель: стрелки, диапазон дат и возврат к текущей неделе. */
export function WeekNav({ weekStart, onChange, previousLabel, nextLabel, thisWeekLabel }: WeekNavProps) {
  const start = noon(weekStart);
  const currentWeek = toLocalDate(weekOf(new Date())[0]);

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        aria-label={previousLabel}
        title={previousLabel}
        onClick={() => onChange(toLocalDate(shiftDays(start, -7)))}
      >
        <ChevronLeft size={16} />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label={nextLabel}
        title={nextLabel}
        onClick={() => onChange(toLocalDate(shiftDays(start, 7)))}
      >
        <ChevronRight size={16} />
      </Button>
      <span className="ml-1 text-sm font-medium">
        {`${formatDayMonth(start)} – ${formatDayMonth(shiftDays(start, 6))}`}
      </span>
      {weekStart !== currentWeek && (
        <Button variant="ghost" size="sm" onClick={() => onChange(currentWeek)}>
          {thisWeekLabel}
        </Button>
      )}
    </div>
  );
}
