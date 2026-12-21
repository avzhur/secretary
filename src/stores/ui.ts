import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'light' | 'dark' | 'system';

interface UiState {
  theme: Theme;
  /** Боковая панель свёрнута до иконок */
  sidebarCollapsed: boolean;
  /** Боковая панель открыта на узком экране */
  sidebarOpen: boolean;
  quickAddOpen: boolean;
  paletteOpen: boolean;
  hotkeysOpen: boolean;
  assistantOpen: boolean;
  setTheme: (theme: Theme) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  set: (patch: Partial<UiState>) => void;
}

export const THEME_STORAGE_KEY = 'secretary-ui';

/** Тёмная ли тема для выбранного режима. */
export function isDark(theme: Theme): boolean {
  return theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

/** Применяет тему к документу: класс dark на <html> включают тёмные цвета. */
export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', isDark(theme));
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: 'system',
      sidebarCollapsed: false,
      sidebarOpen: false,
      quickAddOpen: false,
      paletteOpen: false,
      hotkeysOpen: false,
      assistantOpen: false,
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      set: (patch) => set(patch),
    }),
    {
      name: THEME_STORAGE_KEY,
      // Открытые панели и меню не восстанавливаются после перезагрузки
      partialize: (state) => ({ theme: state.theme, sidebarCollapsed: state.sidebarCollapsed }),
    },
  ),
);
