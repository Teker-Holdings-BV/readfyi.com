import { useEffect, useState } from "react";

const COUNT_UP_MS = 1400;

// Gentle ease-out: a steeper curve (like expo) covers most of the count in
// the first ~150ms, which reads as instant.
const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface CountUpOptions {
  /** Decimal places to count in. Defaults to 0 (whole numbers). */
  decimals?: number;
  /** Holds the count at 0 until true, e.g. until the element is on screen. */
  enabled?: boolean;
}

/**
 * Counts from 0 up to `target` once it arrives and is enabled, to `decimals`
 * places. Skips the animation when the value is ready on first render, or the
 * reader prefers less motion.
 */
export const useCountUp = (
  target: number | undefined,
  options: CountUpOptions = {},
) => {
  const { decimals = 0, enabled = true } = options;
  const ready = target !== undefined && enabled;
  // Captured once: a value that is ready on first render (e.g. cached by SWR)
  // is shown as is.
  const [readyOnMount] = useState(ready);
  const [animated, setAnimated] = useState(0);

  useEffect(() => {
    if (target === undefined || !enabled || readyOnMount) return;
    if (prefersReducedMotion()) return;

    let frame: number;
    const start = performance.now();
    const factor = 10 ** decimals;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / COUNT_UP_MS);
      setAnimated(
        progress === 1
          ? target
          : Math.round(easeOutQuad(progress) * target * factor) / factor,
      );
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, [target, enabled, decimals, readyOnMount]);

  if (target === undefined || !enabled) return 0;
  if (readyOnMount || prefersReducedMotion()) return target;
  return animated;
};
