import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Объединяет классы Tailwind: конфликтующие у последнего приоритет. */
export function cn(...inputs: Array<string | false | null | undefined>): string {
  return twMerge(clsx(inputs));
}
