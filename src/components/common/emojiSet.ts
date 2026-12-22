import { ru } from '@/i18n/ru';

/** Набор эмодзи для выбора в поле привычки, разбитый по темам. */
export const EMOJI_GROUPS: ReadonlyArray<{ label: string; emojis: ReadonlyArray<string> }> = [
  {
    label: ru.habits.emojiGroups.work,
    emojis: ['💼', '📚', '✏️', '📝', '📖', '🎓', '💡', '📌', '📎', '🗂️', '📊', '📈', '🗓️', '⏰', '💻', '⌨️', '📋', '🔍'],
  },
  {
    label: ru.habits.emojiGroups.health,
    emojis: ['🏃', '🚶', '🚴', '🏊', '🧘', '💪', '🥗', '💧', '😴', '🦷', '🧼', '⚽', '🏀', '🎾', '🏋️', '🤸'],
  },
  {
    label: ru.habits.emojiGroups.home,
    emojis: ['🏠', '🧹', '🧺', '🍳', '🛒', '🚿', '🪴', '🛏️', '🐕', '🐈', '🌱', '🕯️', '☕', '🍽️', '🔧', '🧴'],
  },
  {
    label: ru.habits.emojiGroups.leisure,
    emojis: ['🎨', '🎸', '🎹', '🎧', '🎬', '📷', '✈️', '🏖️', '⛰️', '🎮', '🎲', '🧩', '🎭', '🎤', '🍿', '🌍'],
  },
  {
    label: ru.habits.emojiGroups.food,
    emojis: ['🍎', '🥦', '🥑', '🍌', '🍓', '🥕', '🍗', '🐟', '🥛', '🍵', '🍲', '🥪', '🍏', '🍇', '🥤', '🍫'],
  },
  {
    label: ru.habits.emojiGroups.mood,
    emojis: ['😀', '😊', '😎', '🤔', '😌', '🥳', '😇', '🌟', '✨', '🔥', '❤️', '🌈', '☀️', '🌙', '⭐', '🌸', '🍀'],
  },
];
