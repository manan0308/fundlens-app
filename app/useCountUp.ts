import { useEffect, useState, type RefObject } from "react";

const DURATION = 500;

/** Counts from the last figure shown to `target`. Jumps straight there when motion is reduced. */
export function useCountUp(target: number, last: RefObject<number>): number {
  const [shown, setShown] = useState(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ? target : last.current,
  );
  useEffect(() => {
    const from = last.current;
    if (
      from === target ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      last.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const progress = Math.min(1, Math.max(0, (now - start) / DURATION));
      const eased = 1 - (1 - progress) ** 3;
      const value = progress === 1 ? target : from + (target - from) * eased;
      last.current = value;
      setShown(value);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, last]);
  return shown;
}
