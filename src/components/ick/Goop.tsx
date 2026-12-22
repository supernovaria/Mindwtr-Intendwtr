// The slime on screen: around the ick view (drips, or a slimed window that is
// wiped clean, a setting), the button that
// overflows, and the flood that covers the window while screens change.
// Nothing here takes clicks or keys, and any click or key ends the motion.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { useSettings } from '../../state/settings';
import { buttonGoop, dripGoop, lerp, wipeGoop, type KeepClear } from './goopPaths';
import { calmMotion, useTween } from './motion';

const cssId = (id: string) => `goop${id.replace(/[^a-zA-Z0-9]/g, '')}`;

/** Small windows get smaller goop. */
function canvas() {
  const scale = Math.min(1.15, window.innerWidth / 1200, window.innerHeight / 820);
  return { scale, width: window.innerWidth / scale, height: window.innerHeight / scale };
}

function clearArea(scale: number): KeepClear | undefined {
  const r = document.querySelector('[data-keep-clear]')?.getBoundingClientRect();
  return r ? { x0: r.left / scale, x1: r.right / scale, y: r.top / scale } : undefined;
}

function draw(svg: SVGSVGElement | null, level: number, flood = 0) {
  if (!svg) return;
  const { scale, width, height } = canvas();
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.innerHTML = dripGoop(level, flood, width, height, clearArea(scale));
}
function drawWiped(svg: SVGSVGElement | null, id: string, level: number) {
  if (!svg) return;
  svg.setAttribute('viewBox', '0 0 1200 820');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.innerHTML = wipeGoop(id, 1 - level);
}

/** The slime at `level` (1 slimy, 0 clean). A change plays in under half a second; `from` is where a new screen starts. */
export function WindowGoop({ level, from: first = level }: { level: number; from?: number }) {
  const look = useSettings((s) => s.goop);
  const svg = useRef<SVGSVGElement>(null);
  const id = cssId(useId());
  const shown = useRef(first);
  const tween = useTween();
  useLayoutEffect(() => {
    const paint = (l: number) => {
      shown.current = l;
      if (look === 'wipe') drawWiped(svg.current, id, l);
      else draw(svg.current, l);
    };
    const from = shown.current;
    paint(from);
    if (from !== level) {
      // Drips let go with a small bounce; a stripe is wiped in one go.
      void tween(look === 'wipe' ? 520 : 420, (t) => paint(lerp(from, level, look === 'wipe' ? t : t + 0.08 * Math.sin(Math.PI * t))));
    }
    const redraw = () => paint(shown.current);
    window.addEventListener('resize', redraw);
    return () => window.removeEventListener('resize', redraw);
  }, [level, id, tween, look]);
  return <svg ref={svg} className="goop" aria-hidden />;
}

interface Flood {
  /** Changes the screen; called while the window is covered. */
  swap: () => void;
  /** How slimy the new screen is: the flood pulls back up to that. */
  level: number;
}
const useFloods = create<{ flood: Flood | null }>(() => ({ flood: null }));

/** Covers the window in goop, changes the screen underneath, and clears again. */
export function flood(swap: () => void, level: number) {
  if (calmMotion() || useFloods.getState().flood) swap();
  else useFloods.setState({ flood: { swap, level } });
}

export function FloodHost() {
  const current = useFloods((s) => s.flood);
  const svg = useRef<SVGSVGElement>(null);
  const tween = useTween(true);
  useEffect(() => {
    if (!current) return;
    let gone = false;
    const { swap, level } = current;
    void (async () => {
      await tween(420, (t) => draw(svg.current, 1, t));
      if (gone) return;
      swap();
      await new Promise((r) => setTimeout(r, 30)); // the new screen is in place before it shows
      if (gone) return;
      // The slimed window is behind it already: this sheet only has to get out of the way.
      const behind = useSettings.getState().goop === 'wipe' ? 0 : level;
      await tween(500, (t) => draw(svg.current, lerp(1, behind, t), 1 - t));
      if (!gone) useFloods.setState({ flood: null });
    })();
    return () => {
      gone = true;
    };
  }, [current, tween]);
  return current ? <svg ref={svg} className="goop goop-flood" aria-hidden /> : null;
}

/** "It's an ick task": slime on the corner, drooping on hover or focus, overflowing on click. */
export function IckButton({ hint, className = '', onOpen, children }: { hint?: string; className?: string; onOpen: () => void; children: React.ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [near, setNear] = useState(false);
  const droop = useRef(0);
  const opening = useRef(false);
  const tween = useTween();
  const paint = (g: number, over: number) => {
    const b = button.current;
    if (b && svg.current) svg.current.innerHTML = buttonGoop(b.offsetWidth, b.offsetHeight, g, over);
  };
  useLayoutEffect(() => {
    if (opening.current) return;
    const from = droop.current;
    const to = near ? 1 : 0;
    if (from === to) return paint(to, 0);
    void tween(260, (t) => {
      droop.current = lerp(from, to, t);
      paint(droop.current, 0);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near]);
  const open = () => {
    if (opening.current) return;
    opening.current = true;
    const from = droop.current;
    void tween(180, (t) => paint(lerp(from, 1, t), t)).then(() => {
      opening.current = false;
      onOpen();
    });
  };
  return (
    <button
      ref={button}
      type="button"
      className={`ick-button ${className}`}
      title={hint}
      onMouseEnter={() => setNear(true)}
      onMouseLeave={() => setNear(false)}
      onFocus={() => setNear(true)}
      onBlur={() => setNear(false)}
      onClick={open}
    >
      {children}
      <svg ref={svg} className="ick-button-goop" aria-hidden />
    </button>
  );
}
