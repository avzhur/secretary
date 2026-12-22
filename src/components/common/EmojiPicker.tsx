import { SmilePlus } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { cn } from '@/lib/cn';
import { ru } from '@/i18n/ru';
import { EMOJI_GROUPS } from './emojiSet';

const PANEL_ID = 'habit-emoji-picker';

interface EmojiPickerButtonProps {
  open: boolean;
  onToggle: () => void;
}

/** Кнопка, раскрывающая панель выбора эмодзи. */
export function EmojiPickerButton({ open, onToggle }: EmojiPickerButtonProps) {
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label={ru.habits.pickEmoji}
      title={ru.habits.pickEmoji}
      aria-expanded={open}
      aria-controls={PANEL_ID}
      onClick={onToggle}
    >
      <SmilePlus size={18} />
    </Button>
  );
}

interface EmojiPickerPanelProps {
  value: string;
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

/** Панель с набором эмодзи по темам; выбор сразу закрывает её. */
export function EmojiPickerPanel({ value, onSelect, onClose }: EmojiPickerPanelProps) {
  const pick = (emoji: string) => {
    onSelect(emoji);
    onClose();
  };

  return (
    <div id={PANEL_ID} className="rounded-xl border border-border bg-muted/30 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{ru.habits.emojiPickerTitle}</p>
        {value && (
          <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => pick('')}>
            {ru.habits.clearEmoji}
          </Button>
        )}
      </div>
      <div className="max-h-56 space-y-3 overflow-y-auto pr-1">
        {EMOJI_GROUPS.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">{group.label}</h3>
            <div className="grid grid-cols-8 gap-1">
              {group.emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={emoji}
                  aria-pressed={value === emoji}
                  onClick={() => pick(emoji)}
                  className={cn(
                    'flex h-8 items-center justify-center rounded-md border border-transparent text-xl leading-none transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    value === emoji && 'border-primary bg-accent',
                  )}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
