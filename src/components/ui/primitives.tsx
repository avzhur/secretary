import type {
  ButtonHTMLAttributes,
  ComponentProps,
  HTMLAttributes,
  LabelHTMLAttributes,
  ReactNode,
} from 'react';
import type { VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { buttonVariants } from './variants';

// --- Кнопка ------------------------------------------------------------------

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

// --- Поля ввода --------------------------------------------------------------

const fieldClass =
  'w-full rounded-lg border border-border bg-background px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive';

/** Поле ввода; ref передаётся как обычный props (React 19). */
export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(fieldClass, 'h-9', className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(fieldClass, 'min-h-20 resize-y py-2', className)} {...props} />;
}

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-sm font-medium leading-none', className)} {...props} />;
}

interface FieldProps {
  label?: ReactNode;
  /** Подсказка под полем; при ошибке уступает ей место */
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}

/** Поле формы с подписью, подсказкой и сообщением об ошибке. */
export function Field({ label, hint, error, htmlFor, className, children }: FieldProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label !== undefined && (
        <Label htmlFor={htmlFor} className={cn(error ? 'text-destructive' : undefined)}>
          {label}
        </Label>
      )}
      {children}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

// --- Мелочи ------------------------------------------------------------------

type BadgeProps = HTMLAttributes<HTMLSpanElement> & { tone?: 'neutral' | 'primary' | 'danger' | 'success' };

export function Badge({ className, tone = 'neutral', ...props }: BadgeProps) {
  const tones = {
    neutral: 'bg-muted text-muted-foreground',
    primary: 'bg-accent text-accent-foreground',
    danger: 'bg-destructive/10 text-destructive',
    success: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  };
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone], className)}
      {...props}
    />
  );
}

export function Kbd({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-muted px-1 font-sans text-[11px] font-medium text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cn('animate-spin text-muted-foreground', className)} size={18} />;
}

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, hint, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border p-8 text-center', className)}>
      {icon && <div className="text-muted-foreground [&_svg]:h-8 [&_svg]:w-8">{icon}</div>}
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
      {action}
    </div>
  );
}

interface ErrorStateProps {
  message: ReactNode;
  detail?: ReactNode;
  onRetry?: () => void;
  className?: string;
}

/** Сообщение об ошибке загрузки с кнопкой повтора. */
export function ErrorState({ message, detail, onRetry, className }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center',
        className,
      )}
    >
      <p className="text-sm font-medium text-destructive">{message}</p>
      {detail && <p className="max-w-md text-sm text-muted-foreground">{detail}</p>}
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {ru.common.retry}
        </Button>
      )}
    </div>
  );
}
