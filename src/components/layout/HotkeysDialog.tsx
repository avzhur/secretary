import { Kbd } from '@/components/ui/primitives';
import { Dialog } from '@/components/ui/overlays';
import { ru } from '@/i18n/ru';
import { useUiStore } from '@/stores/ui';
import { NAV_KEYS } from './navKeys';

const ACTION_KEYS: ReadonlyArray<{ keys: string[]; label: string }> = [
  { keys: ['Ctrl', 'K'], label: ru.hotkeys.palette },
  { keys: ['Ctrl', 'J'], label: ru.hotkeys.assistant },
  { keys: ['N'], label: ru.hotkeys.quickAdd },
  { keys: ['?'], label: ru.hotkeys.help },
  { keys: ['Esc'], label: ru.hotkeys.close },
];

function KeyRow({ keys, label }: { keys: ReadonlyArray<string>; label: string }) {
  return (
    <li className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <span>{label}</span>
      <span className="flex shrink-0 gap-1">
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </span>
    </li>
  );
}

/** Окно подсказки по горячим клавишам (открывается по `?`). */
export function HotkeysDialog() {
  const open = useUiStore((state) => state.hotkeysOpen);
  const set = useUiStore((state) => state.set);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => set({ hotkeysOpen: next })}
      title={ru.hotkeys.title}
      description={ru.hotkeys.hint}
      size="sm"
    >
      <div className="space-y-5">
        <section>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{ru.hotkeys.navigation}</h3>
          <ul className="mt-1 divide-y divide-border/60">
            {NAV_KEYS.map((item) => (
              <KeyRow key={item.code} keys={[item.keyLabel]} label={item.label} />
            ))}
          </ul>
        </section>
        <section>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{ru.hotkeys.actions}</h3>
          <ul className="mt-1 divide-y divide-border/60">
            {ACTION_KEYS.map((item) => (
              <KeyRow key={item.label} keys={item.keys} label={item.label} />
            ))}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
