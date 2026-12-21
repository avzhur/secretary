import type { DB } from '../db';
import { ApiError } from '../lib/http';
import type { Logger } from '../lib/logger';
import type { CitySuggestion } from '../../shared/nlp';
import type { GeoPlace, WeatherData } from '../../shared/types';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_TTL_MS = 10 * 60 * 1000;
const GEOCODING_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

/** Ответ Open-Meteo в том виде, в каком он приходит; любое поле может отсутствовать. */
export type ForecastResponse = {
  timezone?: string;
  current?: {
    time?: string;
    temperature_2m?: number;
    relative_humidity_2m?: number;
    apparent_temperature?: number;
    is_day?: number;
    precipitation?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    precipitation_probability?: number[];
    weather_code?: number[];
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: number[];
    sunrise?: string[];
    sunset?: string[];
  };
};

const num = (value: number | undefined): number => value ?? 0;
const nums = (list: number[] | undefined, length: number): number[] =>
  Array.from({ length }, (_, i) => num(list?.[i]));
const strs = (list: string[] | undefined, length: number): string[] =>
  Array.from({ length }, (_, i) => list?.[i] ?? '');

/** Приводит ответ Open-Meteo к виду, который получает клиент. */
export function mapForecast(raw: ForecastResponse, city: GeoPlace | null, fetchedAt: string): WeatherData {
  const current = raw.current ?? {};
  const hours = raw.hourly?.time?.length ?? 0;
  const days = raw.daily?.time?.length ?? 0;

  // Кривая на следующие 24 часа: от текущего часа по местному времени города
  const hourlyTime = strs(raw.hourly?.time, hours);
  const from = Math.max(0, current.time ? hourlyTime.indexOf(`${current.time.slice(0, 13)}:00`) : 0);
  const pick = <T>(list: T[]): T[] => list.slice(from, from + 24);

  return {
    fetchedAt,
    timezone: raw.timezone ?? 'UTC',
    city: city ? { name: city.name, country: city.country, lat: city.latitude, lon: city.longitude } : null,
    current: {
      time: current.time ?? '',
      temperature: num(current.temperature_2m),
      apparentTemperature: num(current.apparent_temperature),
      humidity: num(current.relative_humidity_2m),
      isDay: current.is_day === 1,
      precipitation: num(current.precipitation),
      weatherCode: num(current.weather_code),
      windSpeed: num(current.wind_speed_10m),
    },
    hourly: {
      time: pick(hourlyTime),
      temperature: pick(nums(raw.hourly?.temperature_2m, hours)),
      precipitationProbability: pick(nums(raw.hourly?.precipitation_probability, hours)),
      weatherCode: pick(nums(raw.hourly?.weather_code, hours)),
    },
    daily: {
      time: strs(raw.daily?.time, days) as WeatherData['daily']['time'],
      weatherCode: nums(raw.daily?.weather_code, days),
      tempMax: nums(raw.daily?.temperature_2m_max, days),
      tempMin: nums(raw.daily?.temperature_2m_min, days),
      precipitationProbability: nums(raw.daily?.precipitation_probability_max, days),
      sunrise: strs(raw.daily?.sunrise, days),
      sunset: strs(raw.daily?.sunset, days),
    },
    stale: false,
  };
}

export function forecastUrl(lat: number, lon: number): string {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
    timezone: 'auto',
    forecast_days: '7',
  });
  return `${FORECAST_URL}?${params}`;
}

export function geocodingUrl(query: string): string {
  const params = new URLSearchParams({ name: query, count: '8', language: 'ru', format: 'json' });
  return `${GEOCODING_URL}?${params}`;
}

async function getJson<T>(url: string, fetchFn: typeof fetch): Promise<T> {
  const response = await fetchFn(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Open-Meteo ответил ${response.status}`);
  return (await response.json()) as T;
}

function readCache<T>(db: DB, key: string, ttlMs: number): { value: T; fresh: boolean } | null {
  const row = db.prepare('SELECT value, fetched_at FROM weather_cache WHERE key = ?').get(key) as
    | { value: string; fetched_at: string }
    | undefined;
  if (!row) return null;
  try {
    const age = Date.now() - new Date(row.fetched_at).getTime();
    return { value: JSON.parse(row.value) as T, fresh: Number.isFinite(age) && age < ttlMs };
  } catch {
    return null;
  }
}

function writeCache(db: DB, key: string, value: unknown): void {
  db.prepare(
    'INSERT INTO weather_cache (key, value, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at',
  ).run(key, JSON.stringify(value), new Date().toISOString());
}

/** Поиск города по названию. Результаты кэшируются на 30 дней. */
export async function searchCities(
  db: DB,
  query: string,
  fetchFn: typeof fetch = fetch,
): Promise<CitySuggestion[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const key = `geo:${clean.toLowerCase()}`;
  const cached = readCache<CitySuggestion[]>(db, key, GEOCODING_TTL_MS);
  if (cached) return cached.value;
  type GeoResult = { results?: Array<{ name: string; country?: string; admin1?: string; latitude: number; longitude: number }> };
  const data = await getJson<GeoResult>(geocodingUrl(clean), fetchFn);
  const list: CitySuggestion[] = (data.results ?? []).map((r) => ({
    name: r.name,
    admin1: r.admin1 ?? null,
    country: r.country ?? null,
    lat: r.latitude,
    lon: r.longitude,
  }));
  if (list.length > 0) writeCache(db, key, list);
  return list;
}

/**
 * Прогноз для города с кэшем на 10 минут. Если сеть недоступна, отдаётся последний
 * сохранённый прогноз с пометкой stale; когда сохранённого нет — ошибка 502.
 */
export async function getWeather(
  db: DB,
  city: GeoPlace,
  log: Logger,
  fetchFn: typeof fetch = fetch,
): Promise<WeatherData> {
  const key = `weather:${city.latitude.toFixed(4)},${city.longitude.toFixed(4)}`;
  const cached = readCache<WeatherData>(db, key, FORECAST_TTL_MS);
  if (cached?.fresh) return { ...cached.value, stale: false };
  try {
    const raw = await getJson<ForecastResponse>(forecastUrl(city.latitude, city.longitude), fetchFn);
    const weather = mapForecast(raw, city, new Date().toISOString());
    writeCache(db, key, { ...weather, stale: false });
    return weather;
  } catch (err) {
    if (cached) {
      log.warn('Open-Meteo недоступен, отдан сохранённый прогноз', err);
      return { ...cached.value, stale: true };
    }
    log.error('Не удалось получить прогноз погоды', err);
    throw new ApiError(502, 'Погода временно недоступна', 'weather_unavailable');
  }
}
