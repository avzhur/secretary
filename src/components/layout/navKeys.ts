import { ru } from '@/i18n/ru';

/** Клавиши переходов по физическим клавишам: работают и в русской раскладке. */
export const NAV_KEYS: ReadonlyArray<{ code: string; keyLabel: string; to: string; label: string }> = [
  { code: 'KeyT', keyLabel: 'T', to: '/', label: ru.hotkeys.today },
  { code: 'KeyZ', keyLabel: 'Z', to: '/tasks', label: ru.hotkeys.tasks },
  { code: 'KeyP', keyLabel: 'P', to: '/projects', label: ru.hotkeys.projects },
  { code: 'KeyM', keyLabel: 'M', to: '/meetings', label: ru.hotkeys.meetings },
  { code: 'KeyC', keyLabel: 'C', to: '/calendar', label: ru.hotkeys.calendar },
  { code: 'KeyB', keyLabel: 'B', to: '/notes', label: ru.hotkeys.notes },
  { code: 'KeyH', keyLabel: 'H', to: '/habits', label: ru.hotkeys.habits },
  { code: 'KeyO', keyLabel: 'O', to: '/pomodoro', label: ru.hotkeys.pomodoro },
  { code: 'KeyR', keyLabel: 'R', to: '/review', label: ru.hotkeys.review },
  { code: 'KeyW', keyLabel: 'W', to: '/planner', label: ru.hotkeys.planner },
  { code: 'KeyS', keyLabel: 'S', to: '/settings', label: ru.hotkeys.settings },
];
