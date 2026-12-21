import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { CommandPalette } from '@/components/palette/CommandPalette';
import { QuickAddDialog } from '@/components/quickAdd/QuickAddDialog';
import { useUiStore } from '@/stores/ui';
import { NAV_KEYS } from './navKeys';
import { HotkeysDialog } from './HotkeysDialog';

const TYPING_SELECTOR = 'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"]';

/** Глобальные сочетания клавиш: палитра Ctrl+K, быстрое добавление N, переходы и подсказка `?`. */
export function GlobalHotkeys() {
  const navigate = useNavigate();
  const quickAddOpen = useUiStore((state) => state.quickAddOpen);
  const paletteOpen = useUiStore((state) => state.paletteOpen);
  const hotkeysOpen = useUiStore((state) => state.hotkeysOpen);
  const assistantOpen = useUiStore((state) => state.assistantOpen);
  const set = useUiStore((state) => state.set);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyK') {
        if (quickAddOpen || hotkeysOpen || assistantOpen) return;
        event.preventDefault();
        set({ paletteOpen: !paletteOpen });
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyJ') {
        if (quickAddOpen || hotkeysOpen) return;
        event.preventDefault();
        set({ assistantOpen: !assistantOpen });
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;

      const target = event.target as HTMLElement | null;
      const typing = Boolean(target?.closest(TYPING_SELECTOR));
      if (event.key === '?' && !typing) {
        event.preventDefault();
        set({ hotkeysOpen: !hotkeysOpen });
        return;
      }

      if (typing || paletteOpen || quickAddOpen || hotkeysOpen || assistantOpen) return;

      if (event.code === 'KeyN') {
        event.preventDefault();
        set({ quickAddOpen: true });
        return;
      }
      const nav = NAV_KEYS.find((item) => item.code === event.code);
      if (nav) {
        event.preventDefault();
        void navigate(nav.to);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, paletteOpen, quickAddOpen, hotkeysOpen, assistantOpen, set]);

  return (
    <>
      <QuickAddDialog />
      <CommandPalette />
      <HotkeysDialog />
    </>
  );
}
