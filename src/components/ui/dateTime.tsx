import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CalendarDays, Clock, Minus, Plus } from 'lucide-react';
import { MiniCalendar } from '@/components/calendar/MiniCalendar';
import { Popover } from '@/components/ui/overlays';
import { cn } from '@/lib/cn';
import { formatDayMonth, noon, toLocalDate } from '@/lib/dates';
import { ru } from '@/i18n/ru';

const triggerClass =
  'flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 text-left text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive';

const MINUTE_STEP = 5;

const panelButtonClass = 'rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

// --- Дата --------------------------------------------------------------------

interface DateFieldProps {
  /** Дата в виде ГГГГ-ММ-ДД; пустая строка — не задана */
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Показывать «Очистить» в календаре */
  clearable?: boolean;
  invalid?: boolean;
  className?: string;
}

/** Поле даты: кнопка с подписью и календарь в стиле приложения. */
export function DateField({
  value,
  onChange,
  ariaLabel,
  id,
  placeholder = ru.common.noDate,
  disabled,
  clearable = true,
  invalid,
  className,
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const selected = value === '' ? null : noon(value);

  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      className="w-[17.5rem] p-0"
      trigger={
        <button
          id={id}
          type="button"
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          className={cn(triggerClass, className)}
        >
          <span className={cn('truncate', selected === null && 'text-muted-foreground')}>
            {selected === null ? placeholder : formatDayMonth(selected)}
          </span>
          <CalendarDays size={15} className="shrink-0 text-muted-foreground" />
        </button>
      }
    >
      <div className="p-2">
        <MiniCalendar bare anchor={selected ?? new Date()} onPick={(date) => pick(toLocalDate(date))} />
        <div className="mt-1 flex items-center justify-between gap-2 border-t border-border px-1 pt-2">
          <div className="flex items-center gap-0.5">
            <button type="button" className={panelButtonClass} onClick={() => pick(toLocalDate(new Date()))}>
              {ru.common.today}
            </button>
            <button type="button" className={panelButtonClass} onClick={() => pick(toLocalDate(new Date(Date.now() + 86_400_000)))}>
              {ru.common.tomorrow}
            </button>
          </div>
          {clearable && selected !== null && (
            <button
              type="button"
              className={cn(panelButtonClass, 'text-destructive hover:bg-destructive/10 hover:text-destructive')}
              onClick={() => pick('')}
            >
              {ru.common.clear}
            </button>
          )}
        </div>
      </div>
    </Popover>
  );
}

// --- Время -------------------------------------------------------------------

interface TimeColumnProps {
  label: string;
  values: ReadonlyArray<number>;
  selected: number | null;
  onPick: (value: number) => void;
}

/** Прокручиваемый столбец часов или минут с подсветкой выбранного значения. */
function TimeColumn({ label, values, selected, onPick }: TimeColumnProps) {
  const selectedRef = useRef<HTMLButtonElement>(null);

  // Открыли панель — выбранное значение сразу видно, без ручной прокрутки
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  return (
    <div className="min-w-0">
      <p className="mb-1 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <div className="flex max-h-44 flex-col gap-0.5 overflow-y-auto pr-0.5">
        {values.map((item) => (
          <button
            key={item}
            ref={item === selected ? selectedRef : undefined}
            type="button"
            aria-pressed={item === selected}
            onClick={() => onPick(item)}
            className={cn(
              'flex h-7 shrink-0 items-center justify-center rounded-md text-sm tabular-nums transition-colors',
              item === selected
                ? 'bg-primary font-semibold text-primary-foreground hover:bg-primary-hover'
                : 'text-foreground hover:bg-muted',
            )}
          >
            {pad(item)}
          </button>
        ))}
      </div>
    </div>
  );
}

interface TimePanelProps {
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  onClear?: () => void;
}

function TimePanel({ value, onChange, onClose, onClear }: TimePanelProps) {
  const now = new Date();
  const hours = value === '' ? null : Number(value.slice(0, 2));
  const minutes = value === '' ? null : Number(value.slice(3, 5));
  const minuteValues = Array.from({ length: 60 / MINUTE_STEP }, (_, index) => index * MINUTE_STEP);
  if (minutes !== null && !minuteValues.includes(minutes)) minuteValues.push(minutes);
  minuteValues.sort((a, b) => a - b);

  const pickHour = (hour: number) => {
    onChange(`${pad(hour)}:${pad(minutes ?? 0)}`);
  };

  const pickMinute = (minute: number) => {
    onChange(`${pad(hours ?? now.getHours())}:${pad(minute)}`);
    onClose();
  };

  return (
    <div className="w-56 p-3">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-xs font-medium text-muted-foreground">{ru.common.time}</span>
        <span className="text-sm font-semibold tabular-nums">{value === '' ? '--:--' : value}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <TimeColumn
          label={ru.common.hoursTitle}
          values={Array.from({ length: 24 }, (_, index) => index)}
          selected={hours}
          onPick={pickHour}
        />
        <TimeColumn label={ru.common.minutesTitle} values={minuteValues} selected={minutes} onPick={pickMinute} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
        <button
          type="button"
          className={panelButtonClass}
          onClick={() => {
            onChange(`${pad(now.getHours())}:${pad(now.getMinutes())}`);
            onClose();
          }}
        >
          {ru.common.now}
        </button>
        {value !== '' && onClear && (
          <button
            type="button"
            className={cn(panelButtonClass, 'text-destructive hover:bg-destructive/10 hover:text-destructive')}
            onClick={onClear}
          >
            {ru.common.clear}
          </button>
        )}
      </div>
    </div>
  );
}

interface TimeFieldProps {
  /** Время в виде ЧЧ:ММ; пустая строка — не задано */
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Показывать «Очистить» в панели выбора */
  clearable?: boolean;
  invalid?: boolean;
  className?: string;
}

/** Поле времени: кнопка с часами и выбор часов и минут в стиле приложения. */
export function TimeField({
  value,
  onChange,
  ariaLabel,
  id,
  placeholder = '--:--',
  disabled,
  clearable = true,
  invalid,
  className,
}: TimeFieldProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      className="p-0"
      trigger={
        <button
          id={id}
          type="button"
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          className={cn(triggerClass, className)}
        >
          <span className={cn('tabular-nums', value === '' && 'text-muted-foreground')}>{value === '' ? placeholder : value}</span>
          <Clock size={15} className="shrink-0 text-muted-foreground" />
        </button>
      }
    >
      <TimePanel
        value={value}
        onChange={onChange}
        onClose={() => setOpen(false)}
        onClear={
          clearable
            ? () => {
                onChange('');
                setOpen(false);
              }
            : undefined
        }
      />
    </Popover>
  );
}

// --- Число -------------------------------------------------------------------

interface NumberStepperProps {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  id?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Разрешить дробные значения (например, шаг 0,1) */
  decimal?: boolean;
  suffix?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}

/** Числовое поле с кнопками «минус» и «плюс» — без системных стрелок. */
export function NumberStepper({
  value,
  onChange,
  ariaLabel,
  id,
  min = 0,
  max,
  step = 1,
  decimal = false,
  suffix,
  placeholder,
  disabled,
  invalid,
  className,
}: NumberStepperProps) {
  const current = value.trim() === '' ? null : Number(decimal ? value.replace(',', '.') : value);
  const atMin = current !== null && !Number.isNaN(current) && current <= min;
  const atMax = current !== null && max !== undefined && current >= max;

  const decimals = String(step).split('.')[1]?.length ?? 0;
  const format = (next: number) => (decimals > 0 ? String(Number(next.toFixed(decimals))) : String(next));

  const bump = (direction: 1 | -1) => {
    const base = current === null || Number.isNaN(current) ? (direction === 1 ? min - step : min + step) : current;
    const next = base + direction * step;
    const clamped = max === undefined ? Math.max(min, next) : Math.min(max, Math.max(min, next));
    onChange(format(clamped));
  };

  const sanitize = (raw: string) => {
    if (!decimal) return raw.replace(/[^\d]/g, '');
    const normalized = raw.replace(/,/g, '.').replace(/[^\d.]/g, '');
    const [whole, ...rest] = normalized.split('.');
    return rest.length > 0 ? `${whole}.${rest.join('')}` : whole;
  };

  const stepButton =
    'flex w-8 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40';

  return (
    <div
      className={cn(
        'flex h-9 items-stretch overflow-hidden rounded-lg border border-border bg-background transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30',
        invalid && 'border-destructive',
        disabled && 'opacity-50',
        className,
      )}
    >
      <button
        type="button"
        aria-label={`${ru.common.decrease}: ${ariaLabel}`}
        disabled={disabled || atMin}
        onClick={() => bump(-1)}
        className={stepButton}
      >
        <Minus size={14} />
      </button>
      <input
        id={id}
        type="text"
        inputMode={decimal ? 'decimal' : 'numeric'}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(sanitize(event.target.value))}
        className="min-w-0 flex-1 border-0 bg-transparent px-1 text-center text-sm tabular-nums outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
      />
      {suffix && <span className="flex shrink-0 items-center pr-1 text-xs text-muted-foreground">{suffix}</span>}
      <button
        type="button"
        aria-label={`${ru.common.increase}: ${ariaLabel}`}
        disabled={disabled || atMax}
        onClick={() => bump(1)}
        className={stepButton}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}
