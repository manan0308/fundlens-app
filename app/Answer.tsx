import { ArrowRight } from "lucide-react";
import { useState, type RefObject } from "react";
import type { FundOverlap } from "../lib/stockLookthrough";
import { pct, plural, shortName } from "./format";
import Pager from "./Pager";
import { useCountUp } from "./useCountUp";

const SIZE = 6;

export default function OverlapAnswer({
  pairs,
  current,
  onPick,
  onStocks,
  lastFigure,
}: {
  pairs: FundOverlap[];
  current: FundOverlap;
  onPick: (pair: FundOverlap) => void;
  onStocks: () => void;
  lastFigure: RefObject<number>;
}) {
  const [page, setPage] = useState(0);
  const figure = useCountUp(current.overlapPct, lastFigure);
  const shownPage = Math.min(page, Math.ceil(pairs.length / SIZE) - 1);
  const count = plural(current.commonStocks, "stock");
  const names = `${shortName(current.firstName)} and ${shortName(current.secondName)}`;
  const verdict = !current.commonStocks
    ? `${names} share no stocks.`
    : pairs.length === 1
      ? `of each fund is the same. They share ${count}.`
      : current === pairs[0]
        ? `${names} overlap the most.`
        : `${names} overlap.`;
  return (
    <section className="overlap" aria-label="Overlap">
      <div className="overlap-answer">
        <div>
          <p className="answer" data-testid="answer" aria-hidden="true">
            {pct(figure)}
          </p>
          <p className="verdict" data-testid="verdict" aria-live="polite">
            {/* Read out once, without every step of the count. */}
            <span className="sr-only">{pct(current.overlapPct)} </span>
            {verdict}
          </p>
        </div>
        {current.commonStocks > 0 && (
          <button className="primary" onClick={onStocks}>
            See the {count} they share
            <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="pairs">
        {pairs.slice(shownPage * SIZE, (shownPage + 1) * SIZE).map((pair) => (
          <button
            key={`${pair.firstId}|${pair.secondId}`}
            className="pair"
            data-testid="pair"
            aria-pressed={pair === current}
            disabled={pairs.length === 1}
            onClick={() => onPick(pair)}
          >
            <span>
              {shortName(pair.firstName)} + {shortName(pair.secondName)}
            </span>
            <span>{pct(pair.overlapPct)}</span>
            <span className="meter" aria-hidden="true">
              <span style={{ width: `${Math.min(100, pair.overlapPct)}%` }} />
            </span>
          </button>
        ))}
        <Pager page={shownPage} size={SIZE} total={pairs.length} onPage={setPage} />
      </div>
    </section>
  );
}
