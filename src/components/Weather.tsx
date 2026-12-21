// "3° (6° max) ☁": feels-like now, today's feels-like max, a monochrome icon.
// Hover for details, double-click to change the place.
import { useEffect, useState } from 'react';
import type React from 'react';
import { useSettings, type Place } from '../state/settings';
import { describe, iconFor, searchPlaces, useWeather, type WeatherIcon } from '../weather';

const deg = (n: number) => `${Math.round(n)}°`;

export function WeatherBadge() {
  const place = useSettings((s) => s.weatherPlace);
  const update = useSettings((s) => s.update);
  const weather = useWeather((s) => s.weather);
  const error = useWeather((s) => s.error);
  const load = useWeather((s) => s.load);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    void load(place);
  }, [place.latitude, place.longitude, load]); // eslint-disable-line react-hooks/exhaustive-deps

  if (editing) {
    return (
      <span className="weather editing">
        <PlacePicker
          autoFocus
          onPick={(p) => {
            update({ weatherPlace: p });
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </span>
    );
  }

  const w = weather && weather.place.latitude === place.latitude && weather.place.longitude === place.longitude ? weather : null;
  return (
    <span className="weather" tabIndex={0} onDoubleClick={() => setEditing(true)} onKeyDown={(e) => e.key === 'Enter' && setEditing(true)}>
      {w ? (
        <>
          <span className="weather-now">{deg(w.feelsLike)}</span>
          <span className="weather-max">({deg(w.feelsLikeMax)} max)</span>
          <WeatherGlyph icon={iconFor(w.code, w.isDay)} />
        </>
      ) : (
        <span className="muted">{error ? 'Weather unavailable' : 'Weather…'}</span>
      )}
      <span className="weather-tip" role="tooltip">
        <strong>{place.label}</strong>
        {w ? (
          <>
            <span>{describe(w.code)}, {deg(w.temperature)} (feels like {deg(w.feelsLike)})</span>
            <span>Today {deg(w.min)} to {deg(w.max)}, feels like {deg(w.feelsLikeMin)} to {deg(w.feelsLikeMax)}</span>
            {w.precipitationChance !== null && <span>Chance of rain or snow: {w.precipitationChance}%</span>}
            <span>Wind {Math.round(w.windKmh)} km/h · humidity {w.humidity}%</span>
            <span className="muted">Updated {w.fetchedAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} · Open-Meteo</span>
          </>
        ) : (
          error && <span>{error}</span>
        )}
        <span className="muted">Double-click to change the place</span>
      </span>
    </span>
  );
}

/** Type a place, Enter or click a result to choose it. */
export function PlacePicker({ onPick, onCancel, autoFocus }: { onPick: (p: Place) => void; onCancel?: () => void; autoFocus?: boolean }) {
  const [text, setText] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    const name = text.trim();
    if (name.length < 2) {
      setResults([]);
      setStatus(null);
      return;
    }
    const timer = setTimeout(() => {
      searchPlaces(name)
        .then((found) => {
          setResults(found);
          setStatus(found.length ? null : 'No place found');
        })
        .catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)));
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  return (
    <span className="place-picker">
      <input
        className="text-input"
        value={text}
        placeholder="City…"
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) onPick(results[0]);
          if (e.key === 'Escape') onCancel?.();
        }}
        onBlur={() => setTimeout(() => onCancel?.(), 150)}
      />
      {(results.length > 0 || status) && (
        <span className="place-results">
          {results.map((p) => (
            <button key={`${p.latitude},${p.longitude}`} className="place-result" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(p)}>
              {p.label}
            </button>
          ))}
          {status && <span className="muted">{status}</span>}
        </span>
      )}
    </span>
  );
}

export function WeatherGlyph({ icon }: { icon: WeatherIcon }) {
  const cloud = 'M7.5 19h9.5a3.5 3.5 0 0 0 .4-6.98 5 5 0 0 0-9.6-.9A3.5 3.5 0 0 0 7.5 19z';
  const highCloud = 'M7.5 15h9.5a3.5 3.5 0 0 0 .4-6.98 5 5 0 0 0-9.6-.9A3.5 3.5 0 0 0 7.5 15z';
  const parts: Record<WeatherIcon, React.ReactNode> = {
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </>
    ),
    moon: <path d="M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10z" />,
    'partly-day': (
      <>
        <path d="M8 3v1.2M3.6 7.6h1.2M4.9 4.5l.9.9M11.1 4.5l-.9.9M5.4 10.4a3 3 0 1 1 5.3-2.6" />
        <path d={cloud} />
      </>
    ),
    'partly-night': (
      <>
        <path d="M10.5 6.6A3.6 3.6 0 0 1 6 3.5a4 4 0 0 0-1.3 6.6" />
        <path d={cloud} />
      </>
    ),
    cloud: <path d={cloud} />,
    fog: <path d="M4 9h16M6 13h12M4 17h16" />,
    drizzle: (
      <>
        <path d={highCloud} />
        <path d="M9 18v.5M12 19v.5M15 18v.5M10.5 21v.5M13.5 21v.5" />
      </>
    ),
    rain: (
      <>
        <path d={highCloud} />
        <path d="M9 17.5l-1 3M13 17.5l-1 3M17 17.5l-1 3" />
      </>
    ),
    snow: (
      <>
        <path d={highCloud} />
        <path d="M9 18.5v2M8 19.5h2M14 18.5v2M13 19.5h2" />
      </>
    ),
    thunder: (
      <>
        <path d={highCloud} />
        <path d="M12.5 15.5l-2 3.5h3l-2 3.5" />
      </>
    ),
  };
  return (
    <svg className="weather-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {parts[icon]}
    </svg>
  );
}
