// Today's weather from Open-Meteo (free, no key). Only the chosen place's
// coordinates are sent, or the typed name when searching for a place.
import { create } from 'zustand';
import type { Place } from './state/settings';

export interface Weather {
  place: Place;
  /** Current values. */
  temperature: number;
  feelsLike: number;
  code: number;
  isDay: boolean;
  humidity: number;
  windKmh: number;
  /** Today. */
  feelsLikeMax: number;
  feelsLikeMin: number;
  max: number;
  min: number;
  precipitationChance: number | null;
  fetchedAt: Date;
}

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
const REFRESH_MS = 15 * 60 * 1000;

export async function fetchWeather(place: Place): Promise<Weather> {
  const query = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,wind_speed_10m',
    daily: 'apparent_temperature_max,apparent_temperature_min,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: place.timezone ?? 'auto',
    forecast_days: '1',
  });
  const res = await fetch(`${FORECAST}?${query}`);
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`);
  const data = await res.json();
  const c = data.current;
  const d = data.daily;
  return {
    place,
    temperature: c.temperature_2m,
    feelsLike: c.apparent_temperature,
    code: c.weather_code,
    isDay: c.is_day === 1,
    humidity: c.relative_humidity_2m,
    windKmh: c.wind_speed_10m,
    feelsLikeMax: d.apparent_temperature_max[0],
    feelsLikeMin: d.apparent_temperature_min[0],
    max: d.temperature_2m_max[0],
    min: d.temperature_2m_min[0],
    precipitationChance: d.precipitation_probability_max?.[0] ?? null,
    fetchedAt: new Date(),
  };
}

export async function searchPlaces(name: string): Promise<Place[]> {
  const query = new URLSearchParams({ name, count: '6', language: 'en', format: 'json' });
  const res = await fetch(`${GEOCODE}?${query}`);
  if (!res.ok) throw new Error(`Place search answered ${res.status}`);
  const data = await res.json();
  return ((data.results ?? []) as Array<Record<string, unknown>>).map((r) => ({
    name: String(r.name),
    label: [...new Set([r.name, r.admin1, r.country].filter((x): x is string => typeof x === 'string' && x !== ''))].join(', '),
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    timezone: typeof r.timezone === 'string' ? r.timezone : undefined,
  }));
}

/** WMO weather code → words. */
export function describe(code: number): string {
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return code >= 80 ? 'Rain showers' : 'Rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow';
  if (code >= 95) return 'Thunderstorm';
  return 'Unknown';
}

export type WeatherIcon = 'sun' | 'moon' | 'partly-day' | 'partly-night' | 'cloud' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder';

export function iconFor(code: number, isDay: boolean): WeatherIcon {
  if (code <= 1) return isDay ? 'sun' : 'moon';
  if (code === 2) return isDay ? 'partly-day' : 'partly-night';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'thunder';
  return 'cloud';
}

interface WeatherStore {
  weather: Weather | null;
  error: string | null;
  load: (place: Place) => Promise<void>;
}

let timer: ReturnType<typeof setInterval> | undefined;

export const useWeather = create<WeatherStore>((set, get) => ({
  weather: null,
  error: null,
  async load(place) {
    if (timer) clearInterval(timer);
    timer = setInterval(() => void get().load(place), REFRESH_MS);
    try {
      set({ weather: await fetchWeather(place), error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },
}));
