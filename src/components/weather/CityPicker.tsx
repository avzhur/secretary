import { useId, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Check, LoaderCircle, MapPin } from 'lucide-react';
import { POPULAR_CITIES } from '@shared/constants';
import type { CitySuggestion } from '@shared/nlp';
import type { GeoPlace } from '@shared/types';
import { Input } from '@/components/ui/primitives';
import { ru } from '@/i18n/ru';
import { cn } from '@/lib/cn';
import { useCitySearch } from '@/lib/queries';

function labelOf(place: { name: string; country: string | null; admin1?: string | null }): string {
  return [place.name, place.admin1, place.country].filter(Boolean).join(', ');
}

const POPULAR: ReadonlyArray<CitySuggestion> = POPULAR_CITIES.map((city) => ({
  name: city.name,
  admin1: null,
  country: city.country,
  lat: city.lat,
  lon: city.lon,
}));

interface CityPickerProps {
  id?: string;
  value: GeoPlace | null;
  onChange: (place: GeoPlace | null) => void;
  autoFocus?: boolean;
}

/** Поле выбора города: подсказки от Open-Meteo, пока не выбран город — список популярных. */
export function CityPicker({ id, value, onChange, autoFocus }: CityPickerProps) {
  const generatedId = useId();
  const listId = useId();
  const current = value ? labelOf(value) : '';
  const [text, setText] = useState(current);
  const [shownFor, setShownFor] = useState(current);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);

  // Город изменился извне — показываем его название
  if (current !== shownFor) {
    setShownFor(current);
    setText(current);
  }

  const query = text.trim();
  const searching = open && query.length >= 2 && query !== value?.name;
  const search = useCitySearch(query, searching);
  const needle = query.toLowerCase();
  const rows = searching
    ? (search.data ?? [])
    : query
      ? POPULAR.filter((city) => city.name.toLowerCase().includes(needle))
      : POPULAR;
  const busy = searching && search.isFetching && rows.length === 0;

  const pick = (city: CitySuggestion) => {
    onChange({ name: city.name, country: city.country, admin1: city.admin1, latitude: city.lat, longitude: city.lon });
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setCursor((index) =>
        event.key === 'ArrowDown' ? Math.min(index + 1, rows.length - 1) : Math.max(index - 1, 0),
      );
    } else if (event.key === 'Enter' && open && rows[cursor]) {
      event.preventDefault();
      pick(rows[cursor]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  const isCurrent = (city: CitySuggestion) =>
    value !== null && value.name === city.name && value.latitude === city.lat && value.longitude === city.lon;

  return (
    <div className="relative">
      <MapPin size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={id ?? generatedId}
        type="text"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoFocus={autoFocus}
        value={text}
        placeholder={ru.onboarding.cityPlaceholder}
        className="pl-9"
        onChange={(event) => {
          setText(event.target.value);
          setCursor(0);
          setOpen(true);
        }}
        onFocus={(event) => {
          setOpen(true);
          event.target.select();
        }}
        // Небольшая задержка: на сенсорном экране щелчок по подсказке приходит после потери фокуса
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          onMouseDown={(event) => event.preventDefault()}
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-background p-1 shadow-lg animate-pop-in"
        >
          {!searching && rows.length > 0 && (
            <li className="px-2 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">{ru.onboarding.popular}</li>
          )}
          {busy && (
            <li className="flex items-center gap-2 px-2 py-2 text-sm text-muted-foreground">
              <LoaderCircle size={14} className="animate-spin" />
              {ru.onboarding.searching}
            </li>
          )}
          {!busy && rows.length === 0 && (
            <li className="px-2 py-2 text-sm text-muted-foreground">{ru.onboarding.cityNotFound}</li>
          )}
          {rows.map((city, index) => (
            <li key={`${city.name}-${city.lat}-${city.lon}`} role="option" aria-selected={index === cursor}>
              <button
                type="button"
                onClick={() => pick(city)}
                onMouseEnter={() => setCursor(index)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm',
                  index === cursor ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
                )}
              >
                <span className="truncate">
                  {city.name}
                  {(city.admin1 || city.country) && (
                    <span className="text-muted-foreground">
                      , {[city.admin1, city.country].filter(Boolean).join(', ')}
                    </span>
                  )}
                </span>
                {isCurrent(city) && <Check size={14} className="shrink-0" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
