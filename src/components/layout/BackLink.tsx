import { ChevronLeft } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { ru } from '@/i18n/ru';
import { readBackState } from '@/lib/navigation';

interface BackLinkProps {
  /** Target used when the page was opened without a back-navigation state. */
  defaultTo?: string;
  defaultLabel?: string;
}

/** One-click return link to the page the user came from (or to a default parent section). */
export function BackLink({ defaultTo, defaultLabel }: BackLinkProps) {
  const location = useLocation();
  const target =
    readBackState(location.state) ??
    (defaultTo && defaultLabel ? { to: defaultTo, label: defaultLabel } : null);

  if (!target) return null;

  return (
    <nav aria-label={ru.common.back} className="-mt-1 mb-2">
      <Link
        to={target.to}
        className="inline-flex items-center gap-1 rounded-md text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronLeft size={15} />
        {target.label}
      </Link>
    </nav>
  );
}
