import { ru } from '@/i18n/ru';

export type MarkdownTool = 'bold' | 'italic' | 'heading' | 'list' | 'quote' | 'code' | 'link';

interface ToolSpec {
  before?: string;
  after?: string;
  /** Оформление целых строк: заголовок, пункт списка, цитата */
  linePrefix?: string;
  placeholder: string;
}

const TOOLS: Record<MarkdownTool, ToolSpec> = {
  bold: { before: '**', after: '**', placeholder: ru.notes.placeholderText },
  italic: { before: '_', after: '_', placeholder: ru.notes.placeholderText },
  code: { before: '`', after: '`', placeholder: ru.notes.placeholderCode },
  link: { before: '[', after: '](https://)', placeholder: ru.notes.placeholderText },
  heading: { linePrefix: '##', placeholder: '' },
  list: { linePrefix: '-', placeholder: '' },
  quote: { linePrefix: '>', placeholder: '' },
};

export interface TextEdit {
  value: string;
  start: number;
  end: number;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Применяет оформление к выделению. Для строк (заголовок, список, цитата) префикс ставится
 * каждой выделенной строке, а если он уже стоит у всех — снимается.
 */
export function applyMarkdown(textarea: HTMLTextAreaElement, tool: MarkdownTool): TextEdit {
  const spec = TOOLS[tool];
  const { value, selectionStart, selectionEnd } = textarea;

  if (spec.linePrefix) {
    const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
    const prefix = `${spec.linePrefix} `;
    const lines = value.slice(lineStart, selectionEnd).split('\n');
    const allPrefixed = lines.every((line) => line === '' || line.startsWith(prefix));
    const strip = new RegExp(`^${escapeRegExp(spec.linePrefix)} `);
    const changed = lines.map((line) => {
      if (allPrefixed) return line.replace(strip, '');
      return line === '' || line.startsWith(prefix) ? (line === '' ? prefix : line) : `${prefix}${line}`;
    });
    const block = changed.join('\n');
    return { value: `${value.slice(0, lineStart)}${block}${value.slice(selectionEnd)}`, start: lineStart, end: lineStart + block.length };
  }

  const selected = value.slice(selectionStart, selectionEnd) || spec.placeholder;
  const start = selectionStart + (spec.before ?? '').length;
  const wrapped = `${spec.before ?? ''}${selected}${spec.after ?? ''}`;
  return {
    value: `${value.slice(0, selectionStart)}${wrapped}${value.slice(selectionEnd)}`,
    start,
    end: start + selected.length,
  };
}

/** Открытая ссылка «[[…» перед курсором: позиция «[[» и набранный текст. */
export function wikilinkQuery(text: string, caret: number): { from: number; query: string } | null {
  const before = text.slice(0, caret);
  const open = before.lastIndexOf('[[');
  if (open === -1) return null;
  const query = before.slice(open + 2);
  if (/[\]\n|]/.test(query) || query.length > 80) return null;
  return { from: open, query };
}

const MIRRORED_PROPERTIES = [
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'padding-top',
  'padding-left',
  'padding-right',
  'border-width',
  'box-sizing',
  'width',
];

/** Позиция курсора в пикселях относительно поля — чтобы показать подсказку под ним. */
export function caretCoords(textarea: HTMLTextAreaElement, position: number): { top: number; left: number } {
  const style = getComputedStyle(textarea);
  const mirror = document.createElement('div');
  for (const property of MIRRORED_PROPERTIES) {
    mirror.style.setProperty(property, style.getPropertyValue(property));
  }
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordWrap = 'break-word';
  mirror.textContent = textarea.value.slice(0, position);
  const marker = document.createElement('span');
  marker.textContent = '|';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const coords = { top: marker.offsetTop - textarea.scrollTop, left: marker.offsetLeft };
  mirror.remove();
  return coords;
}
