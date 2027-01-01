import { useMemo } from "react";
import type { Selection } from "../lib/fundData";
import {
  aggregateStockLookthrough,
  type FundStockRecord,
  type FundOverlap,
} from "../lib/stockLookthrough";
import { shortName } from "./format";
import { StockDetail } from "./StockList";

const twoDigits = (weight: number): string => weight < 0.005 ? "<0.01%" : weight.toFixed(2) + "%";
const displayName = (company: string) => company.replace(/ (Ltd\.?|Limited)$/i, "");

function Weight({ weight, largest }: { weight: number; largest: number }) {
  return (
    <span className="mirror-weight">
      <span>{twoDigits(weight)}</span>
      <span className="track" aria-hidden="true">
        <span style={{ width: (weight / largest) * 100 + "%" }} />
      </span>
    </span>
  );
}

/** Both sides use the same scale, independent of any user-entered amounts. */
export default function Comparison({
  pair,
  rows,
  stocks,
}: {
  pair: FundOverlap;
  rows: Selection[];
  stocks: FundStockRecord[];
}) {
  const common = useMemo(() => {
    const portfolio = [pair.firstId, pair.secondId].map((fundId) => ({ fundId, value: 1 }));
    const matches = aggregateStockLookthrough(portfolio, stocks).stocks
      .filter((s) => s.fundCount === 2)
      .map((s) => ({
        stock: s,
        left: s.fundWeights[pair.firstId],
        right: s.fundWeights[pair.secondId],
      }));
    return matches.sort((a, b) => Math.min(b.left, b.right) - Math.min(a.left, a.right));
  }, [pair, stocks]);

  if (!common.length) return null;
  const first = rows.find((r) => r.fund.id === pair.firstId)!;
  const second = rows.find((r) => r.fund.id === pair.secondId)!;
  const largest = Math.max(...common.flatMap(({ left, right }) => [left, right]));
  return (
    <section className="mirror" aria-label="Shared stock weights">
      <div className="mirror-head" data-testid="pair">
        <span>{shortName(first.fund.name)}</span>
        <span className="sr-only"> + </span>
        <span>{shortName(second.fund.name)}</span>
      </div>
      <ul>
        {common.slice(0, 6).map(({ stock, left, right }) => (
          <li key={stock.isin}>
            <details>
              <summary aria-label={`${stock.name}, ${pair.firstName} ${twoDigits(left)}, ${pair.secondName} ${twoDigits(right)}`}>
                <Weight weight={left} largest={largest} />
                <strong>{displayName(stock.name)}</strong>
                <Weight weight={right} largest={largest} />
              </summary>
              <StockDetail stock={stock} holders={[first, second]} weighted={false} />
            </details>
          </li>
        ))}
      </ul>
      <small>Weights in each fund, ranked by the smaller weight. Open a stock to see its sources.</small>
    </section>
  );
}
