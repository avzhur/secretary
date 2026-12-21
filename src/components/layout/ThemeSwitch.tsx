import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { ru } from '@/i18n/ru';
import { useUiStore, type Theme } from '@/stores/ui';

const OPTIONS: ReadonlyArray<{ value: Theme; label: string; icon: LucideIcon }> = [
  { value: 'light', label: ru.theme.light, icon: Sun },
  { value: 'dark', label: ru.theme.dark, icon: Moon },
  { value: 'system', label: ru.theme.system, icon: Monitor },
];

/** Одна кнопка темы: каждый щелчок переключает светлая → тёмная → системная. */
export function ThemeSwitch() {
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);

  const currentIndex = OPTIONS.findIndex((option) => option.value === theme);
  const index = currentIndex === -1 ? 0 : currentIndex;
  const current = OPTIONS[index]!;
  const next = OPTIONS[(index + 1) % OPTIONS.length]!;

  const currentLabel = `${ru.theme.label}: ${current.label.toLowerCase()}`;
  const nextLabel = next.label.toLowerCase();

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={currentLabel}
      title={`${currentLabel} · далее: ${nextLabel}`}
      onClick={() => setTheme(next.value)}
    >
      <current.icon size={18} />
    </Button>
  );
}
