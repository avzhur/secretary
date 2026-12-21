import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { NOTE_LINK_SCHEME, wikilinksToMarkdown } from '@/lib/wikilinks';
import { cn } from '@/lib/cn';

interface MarkdownViewProps {
  markdown: string;
  className?: string;
  /** Щелчок по ссылке [[Заголовок]] */
  onNoteLink?: (title: string) => void;
}

const LINK_CLASS = 'rounded text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary';

/** Отображает Markdown: таблицы, списки задач и ссылки между заметками. */
export function MarkdownView({ markdown, className, onNoteLink }: MarkdownViewProps) {
  return (
    <div
      className={cn(
        'min-w-0 text-sm leading-7 [&_.md-check]:mr-1.5 [&_.md-check]:h-3.5 [&_.md-check]:w-3.5 [&_.md-check]:translate-y-[-2px] [&_.md-check]:accent-primary',
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith(NOTE_LINK_SCHEME)) {
              return (
                <button
                  type="button"
                  onClick={() => onNoteLink?.(decodeURIComponent(href.slice(NOTE_LINK_SCHEME.length)))}
                  className={LINK_CLASS}
                >
                  {children}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer" className={LINK_CLASS}>
                {children}
              </a>
            );
          },
          input: ({ type, checked }: { type?: string; checked?: boolean }) =>
            type === 'checkbox' ? <input type="checkbox" className="md-check" checked={Boolean(checked)} readOnly /> : null,
        }}
      >
        {wikilinksToMarkdown(markdown)}
      </ReactMarkdown>
    </div>
  );
}
