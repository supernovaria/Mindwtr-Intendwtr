// One small tween, used by the goop. Any key or click finishes it at once.
import { useCallback, useEffect, useRef } from 'react';

export const calmMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Returns `run(ms, frame)`: calls `frame(0..1)` each animation frame and resolves
 * at the end. Starting another one, reduced motion, a key or a click jumps to 1.
 */
export function useTween() {
  const finish = useRef<(() => void) | null>(null);
  useEffect(() => {
    const skip = () => finish.current?.();
    window.addEventListener('pointerdown', skip, true);
    window.addEventListener('keydown', skip, true);
    return () => {
      window.removeEventListener('pointerdown', skip, true);
      window.removeEventListener('keydown', skip, true);
      finish.current?.();
    };
  }, []);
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
