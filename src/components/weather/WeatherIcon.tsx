import type { ComponentType } from 'react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  CloudSunRain,
  Cloudy,
  Moon,
  Sun,
} from 'lucide-react';
import { weatherInfo, type WeatherIcon as IconName } from '@shared/constants';
import type { WeatherData } from '@shared/types';
import { toLocalDate } from '@shared/recurrence';

const ICONS: Record<IconName, ComponentType<{ size?: number | string; className?: string }>> = {
  clear: Sun,
  'mostly-clear': Sun,
  partly: CloudSun,
  cloudy: Cloudy,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  sleet: CloudRain,
  snow: CloudSnow,
  showers: CloudSunRain,
  'snow-showers': CloudSnow,
  storm: CloudLightning,
};

/** Иконка погоды по коду Open-Meteo; ясной ночью показывается луна. */
export function WeatherIcon({ code, isDay = true, size = 16, className }: { code: number; isDay?: boolean; size?: number; className?: string }) {
  const info = weatherInfo(code);
  const Icon = info.icon === 'clear' && !isDay ? Moon : ICONS[info.icon] ?? Cloud;
  return <Icon size={size} className={className} role="img" aria-label={info.label} />;
}

export interface DayWeatherProps {
  weather: WeatherData | undefined;
  date: Date;
  /** Показывать минимум температуры рядом с максимумом */
  detailed?: boolean;
}

/** Прогноз на день: иконка и температура в шапке дня. */
export function DayWeather({ weather, date, detailed = false }: DayWeatherProps) {
  if (!weather) return null;
  const index = weather.daily.time.indexOf(toLocalDate(date));
  const code = weather.daily.weatherCode[index];
  if (code === undefined) return null;

  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title={weatherInfo(code).label}>
      <WeatherIcon code={code} size={14} />
      <span>{`${Math.round(weather.daily.tempMax[index])}°`}</span>
      {detailed && <span className="opacity-60">{`${Math.round(weather.daily.tempMin[index])}°`}</span>}
    </span>
  );
}
