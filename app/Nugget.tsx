import { Lightbulb, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import type { Selection } from "../lib/fundData";
import {
  aggregateStockLookthrough,
  type FundOverlap,
  type FundStockRecord,
} from "../lib/stockLookthrough";
import { amountOf, pct, plural, shortName } from "./format";

const TOP = 10;
const company = (name: string): string => name.replace(/ (Ltd|Corp)\.$/, "");

/** Plain facts about the chosen funds. They describe; they never suggest what to do. */
function factsFor(
  rows: Selection[],
  stocks: FundStockRecord[],
  pairs: FundOverlap[],
  weighted: boolean,
): string[] {
  const held = aggregateStockLookthrough(
    rows.map((row) => ({ fundId: row.fund.id, value: 1 })),
    stocks,
  ).stocks;
  const byMoney = aggregateStockLookthrough(
    rows.map((row) => ({ fundId: row.fund.id, value: weighted ? amountOf(row) : 1 })),
    stocks,
  ).stocks;
  if (!held.length) return [];
  const facts: string[] = [];
  const common = held.reduce((best, next) => (next.fundCount > best.fundCount ? next : best));
  if (common.fundCount > 1)
    facts.push(
      common.fundCount === rows.length
        ? `${company(common.name)} is in ${rows.length === 2 ? "both" : `all ${rows.length}`} of your funds.`
        : `${company(common.name)} is in ${common.fundCount} of your ${rows.length} funds.`,
    );
  facts.push(
    `Through ${rows.length === 1 ? "this fund" : "these funds"}, you own a slice of ${held.length.toLocaleString("en-IN")} listed ${held.length === 1 ? "company" : "companies"}.`,
  );
  const sharesKnown = weighted || rows.length === 1;
  if (sharesKnown && byMoney.length > TOP) {
    const top = byMoney.slice(0, TOP).reduce((sum, stock) => sum + stock.portfolioPct, 0);
    facts.push(
      `Your ${TOP} biggest stocks hold ${pct(top)} of ${rows.length === 1 ? "this fund" : "your money"}.`,
    );
  }
  if (sharesKnown)
    facts.push(
      `Of every ₹100 you have here, ₹${byMoney[0].portfolioPct.toFixed(1)} sits in ${company(byMoney[0].name)}.`,
    );
  const single = held.filter((stock) => stock.fundCount === 1).length;
  if (rows.length > 1 && single > 0)
    facts.push(
      `${single.toLocaleString("en-IN")} of your ${plural(held.length, "stock")} ${single === 1 ? "is" : "are"} in just one fund.`,
    );
  const least = pairs.at(-1);
  if (least && pairs.length > 1)
    facts.push(
      `${shortName(least.firstName)} and ${shortName(least.secondName)} have the least in common: ${pct(least.overlapPct)}.`,
    );
  return facts;
}

export default function Nugget({
  rows,
  stocks,
  pairs,
  weighted,
}: {
  rows: Selection[];
  stocks: FundStockRecord[];
  pairs: FundOverlap[];
  weighted: boolean;
}) {
  const [turn, setTurn] = useState(0);
  const facts = useMemo(
    () => factsFor(rows, stocks, pairs, weighted),
    [rows, stocks, pairs, weighted],
  );
  if (!facts.length) return null;
  const fact = facts[turn % facts.length];
  return (
    <div className="nugget">
      <Lightbulb size={20} strokeWidth={1.75} aria-hidden="true" />
      <p aria-live="polite">
        <span key={fact} data-testid="nugget">
          {fact}
        </span>
      </p>
      {facts.length > 1 && (
        <button className="icon" aria-label="Another fact" title="Another fact" onClick={() => setTurn(turn + 1)}>
          <RefreshCw size={18} strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}
