import type { ComponentProps, ReactNode } from 'react';
import { Dialog as RadixDialog, DropdownMenu as RadixMenu, Popover as RadixPopover, Tooltip as RadixTooltip } from 'radix-ui';
import { X } from 'lucide-react';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { Button } from './primitives';

// --- Диалог ------------------------------------------------------------------

const DIALOG_WIDTH = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl' } as const;

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** Описание нужно для программ чтения с экрана; если его нет, заголовок скрывается дублированием */
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof DIALOG_WIDTH;
  className?: string;
  /** Не закрывать при щелчке вне окна */
  dismissible?: boolean;
  /** Заголовок скрыт (остаётся для программ чтения с экрана), когда в окне свой крупный заголовок */
  hideTitle?: boolean;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  className,
  dismissible = true,
  hideTitle = false,
}: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-slate-950/50 data-[state=closed]:animate-overlay-out data-[state=open]:animate-overlay-in" />
        <RadixDialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-border bg-background shadow-2xl outline-none data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in',
            DIALOG_WIDTH[size],
            className,
          )}
          onInteractOutside={(event) => {
            if (!dismissible) event.preventDefault();
          }}
        >
          {hideTitle ? (
            // Крупный заголовок рисует само окно, а этот — только для программ чтения с экрана
            <div className="sr-only">
              <RadixDialog.Title>{title}</RadixDialog.Title>
              <RadixDialog.Description>{description ?? title}</RadixDialog.Description>
            </div>
          ) : (
            <div className="px-6 pb-1 pr-14 pt-6">
              <RadixDialog.Title className="text-lg font-semibold leading-tight">{title}</RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="mt-1 text-sm text-muted-foreground">{description}</RadixDialog.Description>
              ) : (
                <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
              )}
            </div>
          )}
          {/* Прокручивается только содержимое — заголовок и кнопки остаются на месте */}
          <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 pt-4', !footer && 'pb-6')}>{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 px-6 pb-6 pt-2">{footer}</div>}
          <RadixDialog.Close
            aria-label={ru.common.close}
            className="absolute right-4 top-4 rounded-md p-1 text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={18} />
          </RadixDialog.Close>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  hint?: ReactNode;
  confirmLabel: string;
  /** Опасное действие — кнопка подтверждения красная */
  danger?: boolean;
  onConfirm: () => void;
  pending?: boolean;
}

/** Вопрос «точно ли?» с двумя кнопками. */
export function ConfirmDialog({ open, onOpenChange, title, hint, confirmLabel, danger, onConfirm, pending }: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      size="sm"
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Отмена
          </Button>
          <Button
            variant={danger ? 'destructive' : 'default'}
            onClick={onConfirm}
            disabled={pending}
            autoFocus
          >
            {pending ? 'Выполняем…' : confirmLabel}
          </Button>
        </>
      }
    >
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </Dialog>
  );
}

// --- Всплывающие панели ------------------------------------------------------

/** Панель, появляющаяся рядом с кнопкой: календарь, выбор даты, мини-карточка. */
export function Popover({
  open,
  onOpenChange,
  trigger,
  children,
  align = 'start',
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  children: ReactNode;
  align?: ComponentProps<typeof RadixPopover.Content>['align'];
  className?: string;
}) {
  return (
    <RadixPopover.Root open={open} onOpenChange={onOpenChange}>
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className={cn('z-50 rounded-xl border border-border bg-background p-3 text-sm shadow-lg outline-none data-[state=open]:animate-pop-in', className)}
        >
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

export function Tooltip({ content, children, side = 'top' }: { content: ReactNode; children: ReactNode; side?: ComponentProps<typeof RadixTooltip.Content>['side'] }) {
  return (
    <RadixTooltip.Provider delayDuration={400}>
      <RadixTooltip.Root>
        <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            side={side}
            sideOffset={6}
            className="z-50 max-w-64 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs text-slate-50 shadow-md data-[state=delayed-open]:animate-fade-in dark:bg-slate-100 dark:text-slate-900"
          >
            {content}
            <RadixTooltip.Arrow className="fill-slate-900 dark:fill-slate-100" />
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}

// --- Меню --------------------------------------------------------------------

export const DropdownMenu = RadixMenu.Root;
export const DropdownMenuTrigger = RadixMenu.Trigger;

export function DropdownMenuContent({ className, children, ...props }: ComponentProps<typeof RadixMenu.Content>) {
  return (
    <RadixMenu.Portal>
      <RadixMenu.Content
        sideOffset={6}
        collisionPadding={12}
        className={cn(
          'z-50 min-w-44 rounded-lg border border-border bg-background p-1 text-sm shadow-lg outline-none data-[state=open]:animate-pop-in',
          className,
        )}
        {...props}
      >
        {children}
      </RadixMenu.Content>
    </RadixMenu.Portal>
  );
}

type MenuEntry = { label: ReactNode; onSelect: () => void; icon?: ReactNode; danger?: boolean; disabled?: boolean };

/** Пункты меню: обычные действия и, при наличии, опасные — внизу с разделителем. */
export function MenuItems({ items }: { items: ReadonlyArray<MenuEntry> }) {
  const safe = items.filter((item) => !item.danger);
  const risky = items.filter((item) => item.danger);
  return (
    <>
      {safe.map((item) => (
        <MenuItem key={String(item.label)} {...item} />
      ))}
      {safe.length > 0 && risky.length > 0 && <RadixMenu.Separator className="my-1 h-px bg-border" />}
      {risky.map((item) => (
        <MenuItem key={String(item.label)} {...item} />
      ))}
    </>
  );
}

function MenuItem({ label, onSelect, icon, danger, disabled }: MenuEntry) {
  return (
    <RadixMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:shrink-0',
        danger && 'text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive',
      )}
    >
      {icon}
      {label}
    </RadixMenu.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <RadixMenu.Label className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{children}</RadixMenu.Label>;
}
