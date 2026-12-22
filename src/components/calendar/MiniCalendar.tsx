import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { WEEKDAYS_SHORT } from '@shared/constants';
import { toLocalDate } from '@shared/recurrence';
import type { DateString } from '@shared/types';
import { formatMonthTitle, monthGrid } from '@/lib/dates';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';

interface MiniCalendarProps {
  /** Выбранная дата; когда основная навигация уходит в другой месяц, мини-календарь следует за ней */
  anchor: Date;
  /** Дни, на которые что-то запланировано */
  marked?: ReadonlySet<DateString>;
  onPick: (date: Date) => void;
  /** Без собственной рамки и фона — когда календарь встроен во всплывающую панель */
  bare?: boolean;
}

const monthStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1, 12);

const NO_MARKS: ReadonlySet<DateString> = new Set();

/** Месяц в боковой панели: быстрый переход к дате, точки у занятых дней. */
export function MiniCalendar({ anchor, marked = NO_MARKS, onPick, bare = false }: MiniCalendarProps) {
  const monthKey = `${anchor.getFullYear()}-${anchor.getMonth()}`;
  const [shownFor, setShownFor] = useState(monthKey);
  const [month, setMonth] = useState(() => monthStart(anchor));

  if (shownFor !== monthKey) {
    setShownFor(monthKey);
    setMonth(monthStart(anchor));
  }

  const days = monthGrid(month);
  const todayDate = toLocalDate(new Date());
  const selected = toLocalDate(anchor);
  const arrow = 'rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground';

  return (
    <div className={cn(bare ? 'p-1' : 'rounded-xl border border-border bg-surface/60 p-3')}>
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12))}
          aria-label={ru.calendar.previous}
          className={arrow}
        >
          <ChevronLeft size={16} />
        </button>
        <span className="text-sm font-semibold">{formatMonthTitle(month)}</span>
        <button
          type="button"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12))}
          aria-label={ru.calendar.next}
          className={arrow}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">
        {WEEKDAYS_SHORT.map((label) => (
          <span key={label} className="py-1">
            {label}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((date) => {
          const key = toLocalDate(date);
          const isSelected = key === selected;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onPick(date)}
              aria-current={isSelected ? 'date' : undefined}
              className={cn(
                'relative mx-auto flex h-8 w-8 items-center justify-center rounded-full text-sm transition-colors hover:bg-muted',
                date.getMonth() !== month.getMonth() && 'text-muted-foreground/50',
                key === todayDate && 'font-semibold text-primary',
                isSelected && 'bg-primary text-primary-foreground hover:bg-primary-hover',
              )}
            >
              {date.getDate()}
              {marked.has(key) && (
                <span
                  aria-hidden="true"
                  className={cn('absolute bottom-0.5 h-1 w-1 rounded-full', isSelected ? 'bg-primary-foreground' : 'bg-primary')}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
