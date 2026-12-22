// The slime on screen: drips along the top of the ick view, the button that
// overflows, and the flood that covers the window while screens change.
// Nothing here takes clicks or keys, and any click or key ends the motion.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { buttonGoop, lerp, windowGoop, type KeepClear } from './goopPaths';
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

function draw(svg: SVGSVGElement | null, id: string, level: number, flood = 0) {
  if (!svg) return;
  const { scale, width, height } = canvas();
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.innerHTML = windowGoop(id, level, flood, width, height, clearArea(scale));
}

/** Drips at `level` (1 slimy, 0 clean); a change pulls them up in under half a second. */
export function WindowGoop({ level }: { level: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const id = cssId(useId());
  const shown = useRef(level);
  const tween = useTween();
  useLayoutEffect(() => {
    const from = shown.current;
    if (from === level) {
      draw(svg.current, id, level);
      return;
    }
    void tween(level < 0.3 ? 500 : 350, (t) => {
      shown.current = lerp(from, level, t);
      draw(svg.current, id, shown.current);
    });
  }, [level, id, tween]);
  useEffect(() => {
    const redraw = () => draw(svg.current, id, shown.current);
    window.addEventListener('resize', redraw);
    return () => window.removeEventListener('resize', redraw);
  }, [id]);
  return <svg ref={svg} className="goop" aria-hidden />;
}

interface Flood {
  /** Changes the screen; called while the window is covered. */
  swap: () => void;
  /** `drips`: pulls back up to that level. `off`: slides off the bottom, leaving it clean. */
  leave: { drips: number } | 'off';
}
const useFloods = create<{ flood: Flood | null }>(() => ({ flood: null }));

/** Covers the window in goop, changes the screen underneath, and clears again. */
export function flood(swap: () => void, leave: Flood['leave']) {
  if (calmMotion() || useFloods.getState().flood) swap();
  else useFloods.setState({ flood: { swap, leave } });
}

export function FloodHost() {
  const current = useFloods((s) => s.flood);
  const svg = useRef<SVGSVGElement>(null);
  const id = cssId(useId());
  const tween = useTween(true);
  useEffect(() => {
    if (!current) return;
    let gone = false;
    const { swap, leave } = current;
    void (async () => {
      await tween(420, (t) => draw(svg.current, id, leave === 'off' ? Math.max(0.3, t) : 1, t));
      if (gone) return;
      swap();
      await new Promise((r) => setTimeout(r, 30)); // the new screen is in place before it shows
      if (gone) return;
      if (leave === 'off') {
        // Upside down, so the strands trail behind the sheet as it slides off.
        svg.current?.classList.add('goop-flipped');
        await tween(700, (t) => draw(svg.current, id, 1, 1 - t));
      } else {
        await tween(500, (t) => draw(svg.current, id, lerp(1, leave.drips, t), 1 - t));
      }
      if (!gone) useFloods.setState({ flood: null });
    })();
    return () => {
      gone = true;
    };
  }, [current, id, tween]);
  return current ? <svg ref={svg} className="goop goop-flood" aria-hidden /> : null;
}

/** "It's an ick task": slime on the corner, drooping on hover or focus, overflowing on click. */
export function IckButton({ hint, className = '', onOpen, children }: { hint?: string; className?: string; onOpen: () => void; children: React.ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const id = cssId(useId());
  const [near, setNear] = useState(false);
  const droop = useRef(0);
  const opening = useRef(false);
  const tween = useTween();
  const paint = (g: number, over: number) => {
    const b = button.current;
    if (b && svg.current) svg.current.innerHTML = buttonGoop(id, b.offsetWidth, b.offsetHeight, g, over);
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
