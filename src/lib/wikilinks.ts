/** Внутренняя схема для ссылок между заметками: [[Заголовок]] → [текст](secretary-note:Заголовок). */
export const NOTE_LINK_SCHEME = 'secretary-note:';

const WIKILINK = /\[\[([^\]|#\n]+)(?:#[^\]|#\n]*)?(?:\|([^\]\n]+))?\]\]/g;

/** Превращает [[Заголовок]] и [[Заголовок|текст]] в обычные ссылки — так их понимает Markdown. */
export function wikilinksToMarkdown(text: string): string {
  return text.replace(WIKILINK, (_match, title: string, label: string | undefined) => {
    const target = title.trim();
    return `[${(label ?? target).trim()}](${NOTE_LINK_SCHEME}${encodeURIComponent(target)})`;
  });
}

/** Заголовки, на которые ссылается текст. */
export function wikilinkTargets(text: string): string[] {
  const titles = new Set<string>();
  for (const match of text.matchAll(WIKILINK)) titles.add(match[1].trim());
  return Array.from(titles);
}
