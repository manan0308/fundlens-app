import { ArrowUpRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { hasCaps, type Bucket, type DataManifest, type Selection } from "../lib/fundData";
import type { FundStockRecord } from "../lib/stockLookthrough";
import {
  amountOf, buckets, combinedSplit, insideOther, longDate, pct, splitOf, splitSentence, visibleBuckets,
  type Split,
} from "./format";
import Pager from "./Pager";

const SIZE = 6;
/** A fund with this much in Other gets its own explanation. */
const LARGE_OTHER = 10;

function Bar({ split, lit }: { split: Split; lit: Bucket | null }) {
  // Every colour stays in place, even at zero, so a change can slide.
  return (
    <div className="bar" aria-hidden="true">
      {buckets.map(({ key }) => (
        <span
          key={key}
          className={lit && lit !== key ? `${key} dim` : key}
          style={{ flexGrow: Math.max(0, split[key]) }}
        />
      ))}
    </div>
  );
}

export default function Mix({
  manifest,
  rows,
  stocks,
  weighted,
  onHoldings,
  children,
}: {
  manifest: DataManifest | undefined;
  rows: Selection[];
  stocks: FundStockRecord[];
  weighted: boolean;
  onHoldings: (fundId: string) => void;
  children?: ReactNode;
}) {
  const [page, setPage] = useState(0);
  const [hovered, setHovered] = useState<Bucket | null>(null);
  const [pinned, setPinned] = useState<Bucket | null>(null);
  const split = combinedSplit(rows, weighted);
  const visible = visibleBuckets(split);
  const other = insideOther(rows, stocks, weighted);
  const wanted = hovered ?? pinned;
  const lit = visible.some(({ key }) => key === wanted) ? wanted : null;
  const ordered = weighted
    ? [...rows].sort((a, b) => amountOf(b) - amountOf(a))
    : rows;
  const shownPage = Math.min(page, Math.ceil(rows.length / SIZE) - 1);
  return (
    <section className="mix" aria-labelledby="split-title">
      <h2 id="split-title" className="headline" data-testid="split">
        {splitSentence(split, rows.length > 1)}
      </h2>
      <Bar split={split} lit={lit} />
      <div className="legend">
        {visible.map(({ key, label }) => (
          <button
            key={key}
            aria-pressed={pinned === key}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setHovered(key);
            }}
            onPointerLeave={() => setHovered(null)}
            onClick={() => setPinned(pinned === key ? null : key)}
          >
            <i className={key} aria-hidden="true" />
            {label} <strong>{pct(split[key])}</strong>
          </button>
        ))}
      </div>
      {manifest?.classificationAsOf && (
        <small className="split-source" data-testid="split-source">
          {manifest.classificationAsOf === manifest.asOf
            ? "Holdings and market caps on " + longDate(manifest.asOf)
            : "Holdings on " + longDate(manifest.asOf) + " · AMFI sizes from " + longDate(manifest.classificationAsOf)}
        </small>
      )}
      {other.length > 0 && split.other >= 0.05 && (
        <p className="centre" data-testid="other-note">
          <strong>Inside Other:</strong> {other.join("  ·  ")}
        </p>
      )}
      {!weighted && rows.length > 1 && (
        <p className="centre">
          This assumes the same amount in each fund. Add your amounts for your
          real split.
        </p>
      )}
      {split.other < 0 && (
        <small className="centre">
          Other is negative because the funds owed more than their cash on that
          date.
        </small>
      )}
      {children}
      {rows.length > 1 ? (
        <div>
          <h3>Fund by fund</h3>
          <ul className="fund-splits">
            {ordered
              .slice(shownPage * SIZE, (shownPage + 1) * SIZE)
              .map(({ fund }) => (
                <li key={fund.id} data-testid="fund-split">
                  <button
                    className="name"
                    aria-label={`See what ${fund.name} holds`}
                    onClick={() => onHoldings(fund.id)}
                  >
                    {fund.name}
                  </button>
                  {hasCaps(fund) ? (
                    <div className="fund-bar">
                      <Bar split={splitOf(fund)} lit={lit} />
                      <small>
                        {visibleBuckets(splitOf(fund))
                          .map(({ key, label }) => `${pct(splitOf(fund)[key])} ${label.replace(" cap", "").toLowerCase()}`)
                          .join("  ·  ")}
                      </small>
                      {splitOf(fund).other >= LARGE_OTHER && (
                        <OtherNote parts={insideOther([{ fund, value: "" }], stocks, false)} />
                      )}
                    </div>
                  ) : (
                    <small className="fund-bar">
                      {fund.pendingReason ?? "This fund’s split isn’t verified yet."}
                    </small>
                  )}
                  <Sources fund={fund} />
                </li>
              ))}
          </ul>
          <Pager page={shownPage} size={SIZE} total={rows.length} onPage={setPage} />
        </div>
      ) : (
        <Sources fund={rows[0].fund} />
      )}
    </section>
  );
}

function OtherNote({ parts }: { parts: string[] }) {
  if (!parts.length) return null;
  return <small>Inside Other: {parts.join("  ·  ")}</small>;
}

function Sources({ fund }: { fund: Selection["fund"] }) {
  if (!fund.source) return null;
  return (
    <div className="links">
      <a
        className="link"
        aria-label={`Official disclosure for ${fund.name}`}
        href={fund.source.url}
        target="_blank"
        rel="noreferrer"
      >
        Source <ArrowUpRight size={15} strokeWidth={1.75} />
      </a>
      {fund.source.underlyingSources?.map((source) => (
        <a className="link" key={source.url} href={source.url} target="_blank" rel="noreferrer">
          ETF source <ArrowUpRight size={15} strokeWidth={1.75} />
        </a>
      ))}
    </div>
  );
}
