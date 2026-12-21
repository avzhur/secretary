import type { Note } from '@shared/types';
import { ru } from '@/i18n/ru';

function cleanLine(line: string): string {
  return line.replace(/^[#>*\d.\s)`]+/, '').replace(/[*_`[\]()#]/g, '').trim();
}

/** Название заметки: заголовок или первая непустая строка текста (так же, как на сервере). */
export function displayTitle(note: Pick<Note, 'title' | 'body'>): string {
  const title = note.title.trim();
  if (title) return title;
  const line = note.body.split(/\r?\n/).map(cleanLine).find((text) => text.length > 0);
  return line ? line.slice(0, 80) : ru.notes.untitled;
}

/** Краткий текст для списка: первые строки без разметки. */
export function noteSnippet(note: Pick<Note, 'body'>, length = 140): string {
  const text = note.body
    .split(/\r?\n/)
    .map(cleanLine)
    .filter((line) => line.length > 0)
    .join(' ');
  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
}
