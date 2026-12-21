import { useId, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';

interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  /** Уже известные метки — подсказки при вводе */
  suggestions?: ReadonlyArray<string>;
  placeholder?: string;
  max?: number;
  className?: string;
}

/** Ввод меток: Enter или запятая добавляет метку, Backspace на пустом поле убирает последнюю. */
export function TagInput({ value, onChange, suggestions = [], placeholder, max = 20, className }: TagInputProps) {
  const listId = useId();
  const [text, setText] = useState('');
  const needle = text.trim().replace(/^#/, '').toLowerCase();
  const options = suggestions
    .filter((name) => !value.includes(name) && name.toLowerCase().includes(needle))
    .slice(0, 8);

  const add = (raw: string) => {
    const name = raw.trim().replace(/^#/, '');
    setText('');
    if (!name || value.includes(name) || value.length >= max) return;
    onChange([...value, name]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      add(text);
    } else if (event.key === 'Backspace' && text === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div
      className={cn(
        'relative flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30',
        className,
      )}
    >
      {value.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground"
        >
          #{tag}
          <button
            type="button"
            aria-label={`${ru.common.delete}: ${tag}`}
            onClick={() => onChange(value.filter((item) => item !== tag))}
            className="rounded text-muted-foreground hover:text-destructive"
          >
            <X size={12} />
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => add(text)}
        placeholder={value.length === 0 ? placeholder : undefined}
        aria-label={placeholder ?? ru.tasks.tags}
        className="h-7 min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
      {text.trim() !== '' && options.length > 0 && (
        <ul
          id={listId}
          className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-border bg-background p-1 shadow-lg animate-pop-in"
        >
          {options.map((name) => (
            <li key={name}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => add(name)}
                className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
              >
                #{name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
