// One small tween, used by the goop. Any key or click finishes it at once.
import { useCallback, useEffect, useRef } from 'react';

export const calmMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Returns `run(ms, frame)`: calls `frame(0..1)` each animation frame and resolves
 * at the end. Starting another one, reduced motion, a key or a click jumps to 1.
 * `covering`: the motion hides a change of screen, so the key or click that ends
 * it is used up; it must not also press something on the screen it reveals.
 */
export function useTween(covering = false) {
  const finish = useRef<(() => void) | null>(null);
  useEffect(() => {
    let held: string | null = null;
    let clickToo = false;
    const useUp = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const skip = (e: Event) => {
      if (!covering) return finish.current?.();
      const key = e instanceof KeyboardEvent ? e : null;
      if (e.type === 'pointerdown') clickToo = false;
      if (key?.repeat && (finish.current || key.key === held)) return useUp(e); // still held down from before
      if (!finish.current) return;
      useUp(e);
      held = key?.key ?? null;
      clickToo = !key;
      setTimeout(() => finish.current?.()); // the new screen comes after this event
    };
    const onClick = (e: Event) => {
      if (!clickToo) return;
      clickToo = false;
      useUp(e);
    };
    const onKeyUp = () => (held = null);
    window.addEventListener('pointerdown', skip, true);
    window.addEventListener('keydown', skip, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', skip, true);
      window.removeEventListener('keydown', skip, true);
      finish.current?.();
    };
  }, [covering]);
  return useCallback((ms: number, frame: (t: number) => void) => {
    finish.current?.();
    return new Promise<void>((resolve) => {
      let raf = 0;
      const end = () => {
        cancelAnimationFrame(raf);
        finish.current = null;
        frame(1);
        resolve();
      };
      if (calmMotion() || document.hidden) return end();
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - start) / ms));
        if (t >= 1) return end();
        frame(easeOut(t));
        raf = requestAnimationFrame(tick);
      };
      finish.current = end;
      raf = requestAnimationFrame(tick);
    });
  }, []);
}
