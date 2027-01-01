import { useState } from "react";
import { hasCaps, type Fund } from "../lib/fundData";
import type { FundOverlap } from "../lib/stockLookthrough";
import { buckets, pct, plural, shortName, splitOf } from "./format";
import ShowMore from "./ShowMore";

const FIRST = 6;

function Headline({ figure, verdict }: { figure: string; verdict: string }) {
  return (
    <div aria-live="polite">
      <p className="answer" data-testid="answer">
        {figure}
      </p>
      <p className="verdict" data-testid="verdict">
        {verdict}
      </p>
    </div>
  );
}

export function OneFundAnswer({ fund }: { fund: Fund }) {
  if (!hasCaps(fund)) return null;
  const split = splitOf(fund);
  const top = buckets.reduce((best, next) =>
    split[next.key] > split[best.key] ? next : best,
  );
  return (
    <section className="answer-block" aria-label="Main finding">
      <Headline
        figure={pct(split[top.key])}
        verdict={`is in ${top.label.toLowerCase()}. Add another fund to see what they share.`}
      />
    </section>
  );
}

export function OverlapAnswer({
  pairs,
  current,
  onPick,
}: {
  pairs: FundOverlap[];
  current: FundOverlap;
  onPick: (pair: FundOverlap) => void;
}) {
  const [shown, setShown] = useState(FIRST);
  const count = plural(current.commonStocks, "stock");
  const names = `${shortName(current.firstName)} and ${shortName(current.secondName)}`;
  const verdict =
    pairs.length === 1
      ? current.commonStocks
        ? `of each fund is the same. They share ${count}.`
        : "These funds share no stocks."
      : current === pairs[0]
        ? `${names} overlap the most. They share ${count}.`
        : `${names} share ${count}.`;
  return (
    <section className="answer-block" aria-label="Main finding">
      <Headline figure={pct(current.overlapPct)} verdict={verdict} />
      {pairs.length > 1 && (
        <div className="pairs">
          {pairs.slice(0, shown).map((pair) => (
            <button
              key={`${pair.firstId}|${pair.secondId}`}
              data-testid="pair"
              aria-pressed={pair === current}
              onClick={() => onPick(pair)}
            >
              <span>
                {shortName(pair.firstName)} + {shortName(pair.secondName)}
              </span>
              <span>{pct(pair.overlapPct)}</span>
            </button>
          ))}
          <ShowMore shown={shown} total={pairs.length} first={FIRST} onChange={setShown} />
        </div>
      )}
    </section>
  );
}
