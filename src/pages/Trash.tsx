import { useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { TrashItem } from '@shared/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { ConfirmDialog } from '@/components/ui/overlays';
import { Badge, Button, EmptyState, ErrorState, Spinner } from '@/components/ui/primitives';
import { formatDateTime } from '@/lib/dates';
import { errorMessage } from '@/lib/notify';
import { ru, formatTemplate } from '@/i18n/ru';
import { useEmptyTrash, usePurgeTrash, useRestoreTrash, useTrash } from '@/lib/queries';

/** Корзина: удалённые объекты с восстановлением и окончательным удалением. */
export function TrashPage() {
  const trash = useTrash();
  const restore = useRestoreTrash();
  const purge = usePurgeTrash();
  const empty = useEmptyTrash();
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [pendingPurge, setPendingPurge] = useState<TrashItem | null>(null);

  const items = trash.data ?? [];
  const pending = restore.isPending || purge.isPending || empty.isPending;

  const restoreItem = (item: TrashItem) => {
    restore.mutate([item.type, item.id], {
      onSuccess: () => toast.success(ru.trash.restored),
    });
  };

  const purgeItem = () => {
    if (!pendingPurge) return;
    purge.mutate([pendingPurge.type, pendingPurge.id], {
      onSuccess: () => {
        toast.success(ru.trash.purged);
        setPendingPurge(null);
      },
    });
  };

  const emptyAll = () => {
    empty.mutate(undefined, {
      onSuccess: () => {
        toast.success(ru.trash.emptied);
        setConfirmEmpty(false);
      },
    });
  };

  return (
    <>
      <PageHeader
        title={ru.trash.title}
        subtitle={ru.trash.subtitle}
        actions={
          <Button
            variant="outline"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            disabled={items.length === 0 || pending}
            onClick={() => setConfirmEmpty(true)}
          >
            <Trash2 size={16} />
            {ru.trash.empty}
          </Button>
        }
      />

      {trash.isPending ? (
        <Spinner className="m-8" />
      ) : trash.isError ? (
        <ErrorState
          message={ru.common.loadingError}
          detail={errorMessage(trash.error)}
          onRetry={() => void trash.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState icon={<Trash2 />} title={ru.trash.emptyTitle} hint={ru.trash.emptyHint} />
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li
              key={`${item.type}:${item.id}`}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/60 px-4 py-3"
            >
              <Badge className="shrink-0">{ru.trash.types[item.type]}</Badge>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {formatTemplate(ru.trash.deletedAt, { date: formatDateTime(item.deletedAt) })}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button variant="outline" size="sm" disabled={pending} onClick={() => restoreItem(item)}>
                  <RotateCcw size={14} />
                  {ru.common.restore}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={pending}
                  onClick={() => setPendingPurge(item)}
                >
                  <Trash2 size={14} />
                  {ru.trash.purge}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirmEmpty}
        onOpenChange={(open) => {
          if (!empty.isPending) setConfirmEmpty(open);
        }}
        title={ru.trash.emptyConfirm}
        confirmLabel={ru.trash.empty}
        danger
        pending={empty.isPending}
        onConfirm={emptyAll}
      />

      <ConfirmDialog
        open={pendingPurge !== null}
        onOpenChange={(open) => {
          if (!open && !purge.isPending) setPendingPurge(null);
        }}
        title={formatTemplate(ru.trash.purgeConfirm, { title: pendingPurge?.title ?? '' })}
        confirmLabel={ru.trash.purge}
        danger
        pending={purge.isPending}
        onConfirm={purgeItem}
      />
    </>
  );
}
