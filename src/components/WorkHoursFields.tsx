import { useId } from 'react';
import { ChoiceChips } from '@/components/ui/forms';
import { Field, Input } from '@/components/ui/primitives';
import { DAY_OPTIONS } from '@/lib/dates';
import { ru } from '@/i18n/ru';

interface WorkHoursFieldsProps {
  days: number[];
  start: string;
  end: string;
  onDays: (days: number[]) => void;
  onStart: (start: string) => void;
  onEnd: (end: string) => void;
  disabled?: boolean;
}

/** Рабочие дни и часы — общий блок первого запуска и настроек. */
export function WorkHoursFields({ days, start, end, onDays, onStart, onEnd, disabled }: WorkHoursFieldsProps) {
  const startId = useId();
  const endId = useId();
  const invalid = end !== '' && start !== '' && end <= start;

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-sm font-medium leading-none">{ru.settings.workDays}</p>
        <ChoiceChips
          ariaLabel={ru.settings.workDays}
          options={DAY_OPTIONS}
          value={days}
          onChange={(next) => onDays([...next].sort((a, b) => a - b))}
        />
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <Field label={ru.settings.workStart} htmlFor={startId} className="w-40">
          <Input id={startId} type="time" value={start} onChange={(event) => onStart(event.target.value)} disabled={disabled} />
        </Field>
        <Field
          label={ru.settings.workEnd}
          htmlFor={endId}
          error={invalid ? ru.settings.workError : undefined}
          className="w-40"
        >
          <Input
            id={endId}
            type="time"
            value={end}
            onChange={(event) => onEnd(event.target.value)}
            aria-invalid={invalid || undefined}
            disabled={disabled}
          />
        </Field>
      </div>
    </div>
  );
}
