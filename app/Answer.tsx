import { ArrowRight } from "lucide-react";
import { useState, type RefObject } from "react";
import type { Selection } from "../lib/fundData";
import type { FundOverlap, FundStockRecord } from "../lib/stockLookthrough";
import { pct, plural, shortName } from "./format";
import Comparison from "./Comparison";
import Pager from "./Pager";
import { useCountUp } from "./useCountUp";

const SIZE = 6;

export default function OverlapAnswer({
  pairs,
  current,
  onPick,
  onStocks,
  lastFigure,
  rows,
  stocks,
}: {
  pairs: FundOverlap[];
  current: FundOverlap;
  onPick: (pair: FundOverlap) => void;
  onStocks: () => void;
  lastFigure: RefObject<number>;
  rows: Selection[];
  stocks: FundStockRecord[];
}) {
  const [page, setPage] = useState(0);
  const figure = useCountUp(current.overlapPct, lastFigure);
  const shownPage = Math.min(page, Math.ceil(pairs.length / SIZE) - 1);
  const count = plural(current.commonStocks, "stock");
  const singlePair = pairs.length === 1;
  const names = `${shortName(current.firstName)} and ${shortName(current.secondName)}`;
  const verdict = !current.commonStocks
    ? `${names} share no stocks.`
    : singlePair
      ? `${count} in common`
      : current === pairs[0]
        ? `${names} overlap the most, with ${count} in common.`
        : `${names} share ${count}.`;
  const incomplete = stocks.some((f) =>
    [current.firstId, current.secondId].includes(f.id) &&
    (f.audit?.unquantifiedEquityCount || f.audit?.unclassifiedListedWeight)
  );
  const all = current.commonStocks > 0 && (
    <button className="link more-stocks" onClick={onStocks}>
      See the {count} they share
      <ArrowRight size={17} aria-hidden="true" />
    </button>
  );
  return (
    <section className={singlePair ? "duo" : "overlap"} aria-label="Overlap">
      <div className="overlap-answer">
        <div className="measure">
          <svg className="dial" viewBox="0 0 90 90" aria-hidden="true" fill="none">
            <circle cx="45" cy="45" r="38" stroke="var(--line)" strokeWidth="10" />
            <circle cx="45" cy="45" r="38" stroke="var(--accent)" strokeWidth="10"
              strokeDasharray={Math.min(100, figure) + " 100"} pathLength="100" transform="rotate(-90 45 45)" />
            <g stroke="var(--accent)" strokeWidth="2.3"><circle cx="39" cy="45" r="10.5"/><circle cx="51" cy="45" r="10.5"/></g>
          </svg>
          <div>
            <p className="answer" aria-hidden="true"><span data-testid="answer">{pct(figure)}</span> <b>overlap</b></p>
            <p className="verdict" data-testid="verdict" aria-live="polite">
              <span className="sr-only">{pct(current.overlapPct)} overlap. </span>
              {verdict}
            </p>
          </div>
        </div>
        {incomplete && <small>Some source weights are unavailable. The reported overlap is a lower bound.</small>}
        {!singlePair && all}
      </div>
      {singlePair ? (
        <>
          <Comparison pair={current} rows={rows} stocks={stocks} />
          {all}
        </>
      ) : (
        <div className="pairs">
          {pairs.slice(shownPage * SIZE, (shownPage + 1) * SIZE).map((pair) => (
            <button
              key={`${pair.firstId}|${pair.secondId}`}
              className="pair"
              data-testid="pair"
              aria-pressed={pair === current}
              onClick={() => onPick(pair)}
            >
              <span>{shortName(pair.firstName)} + {shortName(pair.secondName)}</span>
              <span>{pct(pair.overlapPct)}</span>
              <span className="meter" aria-hidden="true">
                <span style={{ width: `${Math.min(100, pair.overlapPct)}%` }} />
              </span>
            </button>
          ))}
          <Pager page={shownPage} size={SIZE} total={pairs.length} onPage={setPage} />
        </div>
      )}
    </section>
  );
}
