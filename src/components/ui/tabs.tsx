import type { ReactNode } from 'react';
import { Tabs as RadixTabs } from 'radix-ui';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

interface SegmentedProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: ReactNode; icon?: LucideIcon }>;
  ariaLabel: string;
  className?: string;
}

/** Переключатель из нескольких вариантов: виды, фильтры, режимы. */
export function Segmented<T extends string>({ value, onChange, options, ariaLabel, className }: SegmentedProps<T>) {
  return (
    <RadixTabs.Root value={value} onValueChange={(next) => onChange(next as T)} activationMode="manual">
      <RadixTabs.List aria-label={ariaLabel} className={cn('flex items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5', className)}>
        {options.map((option) => (
          <RadixTabs.Trigger
            key={option.value}
            value={option.value}
            className={cn(
              'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-accent data-[state=active]:text-accent-foreground',
              option.icon ? 'justify-center' : undefined,
            )}
          >
            {option.icon && <option.icon size={15} />}
            {option.label}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
    </RadixTabs.Root>
  );
}
