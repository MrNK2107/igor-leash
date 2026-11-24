import { useEffect, useRef, useState } from 'react';
import type { IgorStore } from './store';

const QUERY = '(prefers-reduced-motion: reduce)';

/** True when the user asked for less motion. Live: follows changes of the setting. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(QUERY).matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(QUERY);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/**
 * Drives playback from requestAnimationFrame (the web layer may read time; the domain may not).
 * Runs only while a plan is playing.
 */
export function usePlaybackClock(store: IgorStore, playing: boolean): void {
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!playing) {
      last.current = null;
      return;
    }
    let raf = 0;
    const loop = (now: number) => {
      const prev = last.current;
      last.current = now;
      // Cap the step so a background tab does not skip the whole plan at once.
      if (prev !== null) store.getState().advance(Math.min(0.25, (now - prev) / 1000));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      last.current = null;
    };
  }, [store, playing]);
}
