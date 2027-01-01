import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { hasCaps, type Selection } from "../lib/fundData";
import { amountOf, buckets, pct, splitOf, type Split } from "./format";
import ShowMore from "./ShowMore";

const FIRST = 6;

function Bar({ split }: { split: Split }) {
  const visible = buckets.filter(({ key }) => Math.abs(split[key]) >= 0.05);
  return (
    <>
      <div className="bar" aria-hidden="true">
        {visible.map(({ key }) => (
          <span
            key={key}
            className={key}
            style={{ flex: Math.max(0, split[key]) }}
          />
        ))}
      </div>
      <ul className="legend">
        {visible.map(({ key, label }) => (
          <li key={key}>
            <i className={key} aria-hidden="true" />
            {label} <strong>{pct(split[key])}</strong>
          </li>
        ))}
      </ul>
      {split.other < 0 && (
        <small>
          Cash & other is negative because the fund owed more than its cash on
          that date.
        </small>
      )}
    </>
  );
}

function combined(rows: Selection[], total: number): Split {
  const split: Split = { large: 0, mid: 0, small: 0, international: 0, other: 0 };
  for (const row of rows) {
    const fund = splitOf(row.fund);
    for (const { key } of buckets)
      split[key] += (fund[key] * amountOf(row)) / total;
  }
  return split;
}

export default function Mix({
  rows,
  total,
  weighted,
  onHoldings,
}: {
  rows: Selection[];
  total: number;
  weighted: boolean;
  onHoldings: (fundId: string) => void;
}) {
  const [shown, setShown] = useState(FIRST);
  return (
    <section className="mix" aria-labelledby="mix-title">
      <h2 id="mix-title">What’s inside</h2>
      {weighted && rows.length > 1 && (
        <div className="mix-fund">
          <strong>All your money together</strong>
          <Bar split={combined(rows, total)} />
        </div>
      )}
      {rows.slice(0, shown).map(({ fund }) => (
        <div className="mix-fund" key={fund.id}>
          <span>{fund.name}</span>
          {hasCaps(fund) ? (
            <Bar split={splitOf(fund)} />
          ) : (
            <small>{fund.pendingReason ?? "This fund’s mix isn’t verified yet."}</small>
          )}
          <div className="links">
            {rows.length > 1 && (
              <button
                className="link"
                aria-label={`See what ${fund.name} holds`}
                onClick={() => onHoldings(fund.id)}
              >
                See holdings
              </button>
            )}
            {fund.source && (
              <a
                className="link"
                aria-label={`Official disclosure for ${fund.name}`}
                href={fund.source.url}
                target="_blank"
                rel="noreferrer"
              >
                Source <ArrowUpRight size={15} strokeWidth={1.75} />
              </a>
            )}
            {fund.source?.underlyingSources?.map((source) => (
              <a
                className="link"
                key={source.url}
                href={source.url}
                target="_blank"
                rel="noreferrer"
              >
                ETF source <ArrowUpRight size={15} strokeWidth={1.75} />
              </a>
            ))}
          </div>
        </div>
      ))}
      <ShowMore shown={shown} total={rows.length} first={FIRST} onChange={setShown} />
    </section>
  );
}
