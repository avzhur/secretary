import type { EventKind, Priority, ProjectStatus, TaskStatus } from './types';

export const PRIORITIES: ReadonlyArray<{ value: Priority; label: string }> = [
  { value: 3, label: 'Высокий' },
  { value: 2, label: 'Средний' },
  { value: 1, label: 'Низкий' },
  { value: 0, label: 'Без приоритета' },
];

export const TASK_STATUSES: ReadonlyArray<{ value: TaskStatus; label: string }> = [
  { value: 'todo', label: 'К выполнению' },
  { value: 'doing', label: 'В работе' },
  { value: 'done', label: 'Готово' },
  { value: 'cancelled', label: 'Отменено' },
];

export const PROJECT_STATUSES: ReadonlyArray<{ value: ProjectStatus; label: string }> = [
  { value: 'active', label: 'В работе' },
  { value: 'paused', label: 'Пауза' },
  { value: 'done', label: 'Завершён' },
  { value: 'archived', label: 'В архиве' },
];

export const EVENT_KINDS: ReadonlyArray<{ value: EventKind; label: string }> = [
  { value: 'event', label: 'Событие' },
  { value: 'meeting', label: 'Встреча' },
];

export const PROJECT_COLORS: ReadonlyArray<{ value: string; label: string; hex: string }> = [
  { value: 'indigo', label: 'Индиго', hex: '#6366f1' },
  { value: 'violet', label: 'Фиолетовый', hex: '#8b5cf6' },
  { value: 'rose', label: 'Розовый', hex: '#f43f5e' },
  { value: 'orange', label: 'Оранжевый', hex: '#f97316' },
  { value: 'amber', label: 'Янтарный', hex: '#f59e0b' },
  { value: 'lime', label: 'Лаймовый', hex: '#84cc16' },
  { value: 'green', label: 'Зелёный', hex: '#22c55e' },
  { value: 'teal', label: 'Бирюзовый', hex: '#14b8a6' },
  { value: 'cyan', label: 'Голубой', hex: '#06b6d4' },
  { value: 'blue', label: 'Синий', hex: '#3b82f6' },
  { value: 'slate', label: 'Серый', hex: '#64748b' },
];

export const PROJECT_COLOR_HEX: Record<string, string> = Object.fromEntries(
  PROJECT_COLORS.map((c) => [c.value, c.hex]),
);

export const DEFAULT_PROJECT_COLOR = 'indigo';

export const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const;
export const WEEKDAYS_LONG = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье',
] as const;
export const MONTHS_NOMINATIVE = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
] as const;
export const MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const;

export const DEFAULT_REMINDER_OPTIONS = [0, 5, 10, 15, 30, 60, 1440] as const;

export const POPULAR_CITIES = [
  { name: 'Москва', country: 'Россия', lat: 55.7522, lon: 37.6156 },
  { name: 'Санкт-Петербург', country: 'Россия', lat: 59.9386, lon: 30.3141 },
  { name: 'Новосибирск', country: 'Россия', lat: 55.0084, lon: 82.9357 },
  { name: 'Екатеринбург', country: 'Россия', lat: 56.8389, lon: 60.6057 },
  { name: 'Казань', country: 'Россия', lat: 55.7961, lon: 49.1064 },
  { name: 'Нижний Новгород', country: 'Россия', lat: 56.2965, lon: 43.9361 },
  { name: 'Минск', country: 'Беларусь', lat: 53.9006, lon: 27.559 },
  { name: 'Алматы', country: 'Казахстан', lat: 43.222, lon: 76.8512 },
] as const;

export type WeatherIcon =
  | 'clear'
  | 'mostly-clear'
  | 'partly'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'sleet'
  | 'snow'
  | 'showers'
  | 'snow-showers'
  | 'storm';

const WEATHER_LABELS: Record<number, [string, WeatherIcon]> = {
  0: ['Ясно', 'clear'],
  1: ['Преимущественно ясно', 'mostly-clear'],
  2: ['Переменная облачность', 'partly'],
  3: ['Пасмурно', 'cloudy'],
  45: ['Туман', 'fog'],
  48: ['Изморозь', 'fog'],
  51: ['Лёгкая морось', 'drizzle'],
  53: ['Морось', 'drizzle'],
  55: ['Сильная морось', 'drizzle'],
  56: ['Ледяная морось', 'sleet'],
  57: ['Ледяная морось', 'sleet'],
  61: ['Небольшой дождь', 'rain'],
  63: ['Дождь', 'rain'],
  65: ['Сильный дождь', 'rain'],
  66: ['Ледяной дождь', 'sleet'],
  67: ['Ледяной дождь', 'sleet'],
  71: ['Небольшой снег', 'snow'],
  73: ['Снег', 'snow'],
  75: ['Сильный снег', 'snow'],
  77: ['Снежные зёрна', 'snow'],
  80: ['Небольшой ливень', 'showers'],
  81: ['Ливень', 'showers'],
  82: ['Сильный ливень', 'showers'],
  85: ['Снегопад', 'snow-showers'],
  86: ['Сильный снегопад', 'snow-showers'],
  95: ['Гроза', 'storm'],
  96: ['Гроза с градом', 'storm'],
  99: ['Гроза с градом', 'storm'],
};

export function weatherInfo(code: number): { label: string; icon: WeatherIcon } {
  const entry = WEATHER_LABELS[code];
  return entry ? { label: entry[0], icon: entry[1] } : { label: 'Облачно', icon: 'cloudy' };
}
