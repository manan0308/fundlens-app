import { ArrowUpRight, ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { Selection } from "../lib/fundData";
import {
  aggregateStockLookthrough,
  type AggregatedStock,
  type FundOverlap,
  type FundStockRecord,
} from "../lib/stockLookthrough";
import { amountOf, money, pct, plural, shortName } from "./format";
import Pager from "./Pager";

const SIZE = 6;
const NAMED = 2;
/** "shared" for the chosen pair, "all" for every fund, or one fund's ID. */
export type StockView = "shared" | "all" | (string & {});

function StockRow({
  stock,
  rows,
  pair,
  weighted,
}: {
  stock: AggregatedStock;
  rows: Selection[];
  pair: FundOverlap | null;
  weighted: boolean;
}) {
  const [open, setOpen] = useState(false);
  const weightIn = ({ fund }: Selection): number => stock.fundWeights[fund.id] ?? 0;
  const holders = rows
    .filter(({ fund }) => stock.fundWeights[fund.id] !== undefined)
    .sort((a, b) => weightIn(b) - weightIn(a));
  const hidden = holders.length - NAMED;
  const where = [
    ...holders
      .slice(0, NAMED)
      .map((row) => `${shortName(row.fund.name)} ${pct(weightIn(row))}`),
    ...(hidden > 0 ? [`${hidden} more`] : []),
  ].join("  ·  ");
  const figure = pair
    ? `${pct(Math.min(...holders.map(weightIn)))} in common`
    : weighted
      ? money(stock.value)
      : rows.length > 1
        ? plural(holders.length, "fund")
        : pct(weightIn(holders[0]));
  return (
    <li data-testid="stock">
      <button
        className="stock"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          <strong>{stock.name}</strong>
          {rows.length > 1 && <small>{where}</small>}
        </span>
        <span className="figure">
          {figure}
          {weighted && <small data-testid="share">{pct(stock.portfolioPct)}</small>}
        </span>
        <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open && (
        <StockDetail stock={stock} holders={holders} weighted={weighted} />
      )}
    </li>
  );
}

export function StockDetail({
  stock, holders, weighted,
}: {
  stock: AggregatedStock;
  holders: Selection[];
  weighted: boolean;
}) {
  return (
    <div className="stock-detail">
      {holders.map((row) => {
        const weight = stock.fundWeights[row.fund.id];
        return (
          <div key={row.fund.id}>
            {row.fund.source ? (
              <a
                href={row.fund.source.url}
                target="_blank"
                rel="noreferrer"
              >
                {row.fund.name}{" "}
                <ArrowUpRight size={14} strokeWidth={1.75} />
              </a>
            ) : (
              <span>{row.fund.name}</span>
            )}
            <span>
              {pct(weight)}
              {weighted && ` · ${money((amountOf(row) * weight) / 100)}`}
            </span>
          </div>
        );
      })}
      <small>
        {stock.isin}
        {weighted && ` · ${pct(stock.portfolioPct)} of this money`}
      </small>
    </div>
  );
}

function PrecisionNotes({ rows, stocks }: { rows: Selection[]; stocks: FundStockRecord[] }) {
  const names = (test: (fund: FundStockRecord) => boolean): string => {
    const ids = new Set(stocks.filter(test).map((fund) => fund.id));
    return rows
      .filter((row) => ids.has(row.fund.id))
      .map((row) => row.fund.name)
      .join(", ");
  };
  const tiny = names((fund) => (fund.audit?.unquantifiedEquityCount ?? 0) > 0);
  const unmatched = names((fund) => (fund.audit?.unclassifiedListedWeight ?? 0) > 0);
  return (
    <>
      {tiny && (
        <small>
          {tiny}: a few tiny holdings have no published weight, so totals are
          slightly low.
        </small>
      )}
      {unmatched && (
        <small>
          {unmatched}: some listed holdings have no usable ID and are left out
          of these totals.
        </small>
      )}
    </>
  );
}

export default function StockList({
  rows,
  stocks,
  pair,
  view,
  allWeighted,
  onView,
}: {
  rows: Selection[];
  stocks: FundStockRecord[];
  pair: FundOverlap | null;
  view: StockView;
  allWeighted: boolean;
  onView: (view: StockView) => void;
}) {
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const shared = view === "shared" && pair !== null;
  const only = rows.find((row) => row.fund.id === view);
  const scope = useMemo(
    () =>
      shared
        ? rows.filter(
            ({ fund }) => fund.id === pair.firstId || fund.id === pair.secondId,
          )
        : only
          ? [only]
          : rows,
    [rows, shared, only, pair],
  );
  const weighted =
    !shared && (only ? amountOf(only) > 0 : allWeighted);
  const list = useMemo(() => {
    const result = aggregateStockLookthrough(
      scope.map((row) => ({
        fundId: row.fund.id,
        value: weighted ? amountOf(row) : 1,
      })),
      stocks,
    ).stocks;
    if (!shared) return result;
    const common = (stock: AggregatedStock): number =>
      Math.min(...Object.values(stock.fundWeights));
    return result
      .filter((stock) => stock.fundCount === 2)
      .sort((a, b) => common(b) - common(a));
  }, [scope, stocks, weighted, shared]);
  const needle = query.trim().toLowerCase();
  const found = needle
    ? list.filter((stock) =>
        `${stock.name} ${stock.isin}`.toLowerCase().includes(needle),
      )
    : list;
  const shownPage = Math.min(page, Math.max(0, Math.ceil(found.length / SIZE) - 1));
  const repeated = useMemo(
    () =>
      weighted && !only
        ? list
            .filter((stock) => stock.fundCount > 1)
            .reduce((sum, stock) => sum + stock.portfolioPct, 0)
        : 0,
    [list, weighted, only],
  );
  const scopeMoney = scope.reduce((sum, row) => sum + amountOf(row), 0);
  const title = shared
    ? "In both funds"
    : only
      ? `Inside ${only.fund.name}`
      : weighted
        ? `Where your ${money(scopeMoney)} sits`
        : rows.length > 1
          ? "Every stock you hold"
          : "Biggest holdings";
  return (
    <section className="stocks" aria-labelledby="stocks-title">
      {rows.length > 1 && (
        <div className="switch" role="group" aria-label="Which stocks to show">
          <button aria-pressed={!shared && !only} onClick={() => onView("all")}>
            All stocks
          </button>
          <button aria-pressed={shared} disabled={!pair} onClick={() => onView("shared")}>
            Shared stocks
          </button>
          {only && <button aria-pressed>{shortName(only.fund.name)}</button>}
        </div>
      )}
      <div className="row-between">
        <h2 id="stocks-title" tabIndex={-1}>
          {title}
        </h2>
        <small>
          {shared
            ? `${shortName(pair.firstName)} / ${shortName(pair.secondName)}`
            : plural(list.length, "stock")}
        </small>
      </div>
      {repeated > 0 && (
        <p>{pct(repeated)} of your money is in stocks that more than one fund holds.</p>
      )}
      {list.length > 12 && (
        <label className="find">
          <Search size={18} strokeWidth={1.75} aria-hidden="true" />
          <input
            type="search"
            aria-label="Find a company"
            placeholder="Find a company"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
          />
        </label>
      )}
      <ul className="stock-list">
        {found.slice(shownPage * SIZE, (shownPage + 1) * SIZE).map((stock) => (
          <StockRow
            key={stock.isin}
            stock={stock}
            rows={scope}
            pair={shared ? pair : null}
            weighted={weighted}
          />
        ))}
      </ul>
      {!found.length && (
        <p>{needle ? "No company matches." : "These funds have no listed Indian shares in common."}</p>
      )}
      <Pager page={shownPage} size={SIZE} total={found.length} onPage={setPage} />
      <PrecisionNotes rows={scope} stocks={stocks} />
    </section>
  );
}
