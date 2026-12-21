import { Link } from 'react-router';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Droplets, Sun, Sunrise, Sunset, Wind } from 'lucide-react';
import { WEEKDAYS_SHORT, weatherInfo } from '@shared/constants';
import { Badge, ErrorState, Spinner } from '@/components/ui/primitives';
import { buttonVariants } from '@/components/ui/variants';
import { ApiError } from '@/lib/api';
import { noon, weekdayIndex } from '@/lib/dates';
import { errorMessage } from '@/lib/notify';
import { useWeather } from '@/lib/queries';
import { ru, formatTemplate } from '@/i18n/ru';
import { WeatherIcon } from './WeatherIcon';

/** Время из ISO-строки Open-Meteo вида 2026-12-18T08:12 → «08:12». */
function clock(iso: string | undefined): string {
  return iso ? iso.slice(11, 16) : '--:--';
}

const CARD = 'rounded-xl border border-border bg-surface/60 p-4 sm:p-5';

/** Панель погоды: сейчас, кривая на 24 часа, 7 дней, восход и закат. */
export function WeatherPanel() {
  const weather = useWeather();

  if (weather.isPending) {
    return (
      <section aria-label={ru.weather.title} className={CARD}>
        <Spinner className="m-6" />
      </section>
    );
  }

  if (weather.isError) {
    const noCity = weather.error instanceof ApiError && weather.error.status === 400;
    if (noCity) {
      return (
        <section aria-label={ru.weather.title} className={CARD}>
          <h2 className="text-base font-semibold">{ru.weather.title}</h2>
          <p className="mt-3 text-sm font-medium">{ru.weather.cityMissing}</p>
          <p className="mt-1 text-sm text-muted-foreground">{ru.weather.cityMissingHint}</p>
          <Link to="/settings" className={buttonVariants({ variant: 'outline', size: 'sm', className: 'mt-4' })}>
            {ru.weather.citySettings}
          </Link>
        </section>
      );
    }
    return (
      <ErrorState
        className="p-4"
        message={ru.weather.unavailable}
        detail={errorMessage(weather.error)}
        onRetry={() => void weather.refetch()}
      />
    );
  }

  const data = weather.data;
  const { current, hourly, daily, city } = data;
  const condition = weatherInfo(current.weatherCode);
  const chart = hourly.time.map((time, index) => ({
    time: time.slice(11, 16),
    temp: Math.round(hourly.temperature[index] ?? 0),
  }));
  const sunrise = clock(daily.sunrise[0]);
  const sunset = clock(daily.sunset[0]);

  return (
    <section aria-label={ru.weather.title} className={CARD}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{ru.weather.title}</h2>
          {city && <p className="truncate text-xs text-muted-foreground">{city.name}</p>}
        </div>
        {data.stale && <Badge title={ru.weather.stale}>{ru.weather.stale}</Badge>}
      </div>

      <div className="mt-3 flex items-center gap-4">
        <WeatherIcon code={current.weatherCode} isDay={current.isDay} size={44} className="shrink-0 text-amber-500" />
        <div className="min-w-0">
          <p className="text-3xl font-semibold tabular-nums leading-none">{`${Math.round(current.temperature)}°`}</p>
          <p className="mt-1 truncate text-sm text-muted-foreground">{condition.label}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{formatTemplate(ru.weather.feelsLike, { temp: Math.round(current.apparentTemperature) })}</span>
        <span className="inline-flex items-center gap-1">
          <Droplets size={13} />
          {formatTemplate(ru.weather.humidity, { value: Math.round(current.humidity) })}
        </span>
        <span className="inline-flex items-center gap-1">
          <Wind size={13} />
          {formatTemplate(ru.weather.wind, { value: Math.round(current.windSpeed) })}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Sunrise size={13} className="text-amber-500" />
          {`${ru.weather.sunrise}: ${sunrise}`}
        </span>
        <span className="inline-flex items-center gap-1">
          <Sunset size={13} className="text-orange-500" />
          {`${ru.weather.sunset}: ${sunset}`}
        </span>
      </div>

      {chart.length > 1 && (
        <div className="mt-4">
          <p className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Sun size={13} />
            {ru.weather.hourly}
          </p>
          <div className="h-28" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="weather-temp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="time"
                  interval={Math.max(0, Math.floor(chart.length / 5) - 1)}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                />
                <YAxis hide domain={['dataMin - 2', 'dataMax + 2']} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--background)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    fontSize: 12,
                    color: 'var(--foreground)',
                  }}
                  labelStyle={{ color: 'var(--muted-foreground)' }}
                  formatter={(value) => `${String(value)}°`}
                />
                <Area
                  type="monotone"
                  dataKey="temp"
                  stroke="#6366f1"
                  strokeWidth={2}
                  fill="url(#weather-temp)"
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="mt-4 border-t border-border pt-3">
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">{ru.weather.daily}</p>
        <ul className="space-y-1">
          {daily.time.slice(0, 7).map((date, index) => {
            const code = daily.weatherCode[index] ?? 0;
            const day = noon(date);
            const label = index === 0 ? ru.weather.today : WEEKDAYS_SHORT[weekdayIndex(day)].toLowerCase();
            // Numeric date, e.g. "21.12"
            const dayNumber = `${String(day.getDate()).padStart(2, '0')}.${String(day.getMonth() + 1).padStart(2, '0')}`;
            return (
              <li key={date} className="flex items-center gap-2 text-sm">
                <span className="w-12 shrink-0 text-xs capitalize text-muted-foreground">{label}</span>
                <span className="w-9 shrink-0 text-xs tabular-nums text-muted-foreground">{dayNumber}</span>
                <WeatherIcon code={code} size={16} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={weatherInfo(code).label}>
                  {weatherInfo(code).label}
                </span>
                <span className="shrink-0 tabular-nums">{`${Math.round(daily.tempMax[index] ?? 0)}°`}</span>
                <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">
                  {`${Math.round(daily.tempMin[index] ?? 0)}°`}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
