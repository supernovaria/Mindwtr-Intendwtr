// Small rewards: a badge that lands, a burst from one point, clean sparkles,
// and the full-window moment when an ick task is finished. Flat shapes, CSS
// only. With reduced motion the badges are simply there, without the rest.
import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { calmMotion } from './motion';
import { SLIME } from './goopPaths';

const COLORS = [SLIME.main, '#ffd23f', '#4cb8ff', SLIME.back, '#ff8fb1'];
const STAR = 'M0-10C1-2 2-1 10 0 2 1 1 2 0 10-1 2-2 1-10 0-2-1-1-2 0-10Z';

/** Flat pieces flying out from the middle of whatever holds this. `reach` in px. */
export function Burst({ count = 14, reach = 90, delay = 0, fall = 0 }: { count?: number; reach?: number; delay?: number; fall?: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const angle = ((i + Math.random() * 0.7) / count) * Math.PI * 2;
        const far = reach * (0.6 + Math.random() * 0.5);
        const size = (reach > 60 ? 9 : 6) + Math.random() * (reach > 60 ? 9 : 5);
        return {
          shape: ['dot', 'pill', 'star'][i % 3],
          size,
          style: {
            '--dx': `${Math.cos(angle) * far}px`,
            '--dy': `${Math.sin(angle) * far}px`,
            '--fall': `${fall * (0.6 + Math.random() * 0.6)}px`,
            '--turn': `${Math.random() * 360 - 180}deg`,
            animationDelay: `${delay + Math.random() * 60}ms`,
            color: COLORS[i % COLORS.length],
          } as React.CSSProperties,
        };
      }),
    [count, reach, delay, fall],
  );
  return (
    <span className={`burst${fall ? ' falling' : ''}`} aria-hidden>
      {pieces.map((p, i) => (
        <i key={i} style={p.style}>
          <svg width={p.size * (p.shape === 'star' ? 1.8 : 1.2)} height={p.size * (p.shape === 'star' ? 1.8 : 1.2)} viewBox="-10 -10 20 20">
            {p.shape === 'dot' && <circle r="8" fill="currentColor" />}
            {p.shape === 'pill' && <rect x="-10" y="-4" width="20" height="8" rx="4" fill="currentColor" />}
            {p.shape === 'star' && <path d={STAR} fill="currentColor" />}
          </svg>
        </i>
      ))}
    </span>
  );
}

/** A flat round badge with a check that draws itself as it lands. */
export function Badge({ size = 104 }: { size?: number }) {
  return (
    <svg className="badge" width={size} height={size * 1.06} viewBox="0 0 100 106" aria-hidden>
      <circle cx="50" cy="56" r="50" fill={SLIME.back} />
      <circle cx="50" cy="50" r="50" fill={SLIME.main} />
      <path d="M18 38A35 35 0 0 1 38 18" fill="none" stroke={SLIME.shine} strokeWidth="7" strokeLinecap="round" />
      <path className="badge-check" pathLength="1" d="M29 52 44 67 73 36" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface Glint { key: number; x: number; y: number; size: number; delay: number; color: string }
const glint = (key: number, delay = 0): Glint => ({
  key, delay, x: 4 + Math.random() * 92, y: 5 + Math.random() * 90, size: 14 + Math.random() * 20, color: ['#ffd23f', SLIME.main, '#8fd3ff'][key % 3],
});

/** So clean it sparkles: many at first, then one now and then. Fills its parent. */
export function CleanSparkles({ first = 26 }: { first?: number }) {
  const [glints, setGlints] = useState<Glint[]>(() => (calmMotion() ? [] : Array.from({ length: first }, (_, i) => glint(i, 150 + i * 60))));
  useEffect(() => {
    if (calmMotion()) return;
    let key = first;
    let timer = 0;
    const later = (ms: number) => {
      timer = window.setTimeout(() => {
        if (!document.hidden) setGlints([glint(key++), ...(Math.random() < 0.35 ? [glint(key++, 160)] : [])]);
        later(2200 + Math.random() * 3200);
      }, ms);
    };
    later(150 + first * 60 + 1800);
    return () => clearTimeout(timer);
  }, [first]);
  return (
    <span className="clean-sparkles" aria-hidden>
      {glints.map((g) => (
        <svg key={g.key} width={g.size} height={g.size} viewBox="-10 -10 20 20" style={{ left: `${g.x}%`, top: `${g.y}%`, animationDelay: `${g.delay}ms` }}>
          <path d={STAR} fill={g.color} />
        </svg>
      ))}
    </span>
  );
}

// ---- The whole task done ----

const useCheer = create<{ title: string | null }>(() => ({ title: null }));
export const cheer = (title: string) => useCheer.setState({ title });
const CHEER_MS = 2300;

/** Covers the window for a moment, then goes by itself. Any key or click ends it. */
export function CheerHost() {
  const title = useCheer((s) => s.title);
  useEffect(() => {
    if (title === null) return;
    const end = () => useCheer.setState({ title: null });
    const timer = setTimeout(end, CHEER_MS);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) end();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [title]);
  if (title === null) return null;
  return (
    <div className="cheer" role="status" style={{ '--cheer': `${CHEER_MS}ms` } as React.CSSProperties} onClick={() => useCheer.setState({ title: null })}>
      <div className="badge-spot"><span className="ring" /><Badge size={148} /><Burst count={34} reach={330} delay={170} fall={150} /></div>
      <h1>{title}</h1>
      <p>Done. No more ick.</p>
      <CleanSparkles first={12} />
    </div>
  );
}
