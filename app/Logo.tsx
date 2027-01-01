import { useState } from "react";

const RESTING = 3;
const TOUCHING = 5.5;

/** Two circles that sit as far apart as the chosen funds do. `undefined` means still working it out. */
export default function Logo({
  overlap,
  onHome,
}: {
  overlap: number | null | undefined;
  /** Returns to the start without a reload, so the funds can be brought back. */
  onHome: (() => void) | undefined;
}) {
  const [held, setHeld] = useState<number | null>(null);
  if (overlap !== undefined && overlap !== held) setHeld(overlap);
  const shift = held === null ? RESTING : TOUCHING * (1 - Math.min(100, held) / 100);
  return (
    <a
      href="./"
      className="logo"
      onClick={(event) => {
        if (!onHome || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        onHome();
      }}
    >
      <svg width="33" height="26" viewBox="-1 3 26 18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="5.5" style={{ transform: `translateX(${-shift}px)` }} />
        <circle cx="12" cy="12" r="5.5" style={{ transform: `translateX(${shift}px)` }} />
      </svg>
      FundLens
    </a>
  );
}
