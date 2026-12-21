import { Link } from 'react-router';
import { Compass } from 'lucide-react';
import { buttonVariants } from '@/components/ui/variants';
import { ru } from '@/i18n/ru';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Compass size={28} />
      </span>
      <h1 className="text-2xl font-semibold">{ru.notFound.title}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{ru.notFound.hint}</p>
      <Link to="/" className={buttonVariants({ variant: 'outline' })}>
        {ru.notFound.home}
      </Link>
    </div>
  );
}
