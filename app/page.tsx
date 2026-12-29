import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  CircleHelp,
  Command,
  Copy,
  Database,
  Layers3,
  ListFilter,
  Plus,
  Search,
  Shield,
  X,
} from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import ExchangePanel from "./ExchangePanel";
import { parseBulkPortfolio, remainingBulkInput } from "../lib/lookthrough";
import {
  matchFund,
  mergeSelections,
  searchFunds,
  validValue,
} from "../lib/fundSearch";
import {
  aggregateStockLookthrough,
  pairwiseStockOverlap,
  type FundOverlap,
  type FundStockRecord,
} from "../lib/stockLookthrough";

import { createStockLoader } from "../lib/stockLoader";
import {
  fetchPublicJson,
  validateCatalogue,
  validateManifest,
  hasCaps,
  type DataManifest,
  type Bucket,
  type Fund,
  type Selection,
} from "../lib/fundData";
type Split = Record<Bucket, number>;
const buckets: { key: Bucket; label: string }[] = [
  { key: "large", label: "Large cap" },
  { key: "mid", label: "Mid cap" },
  { key: "small", label: "Small cap" },
  { key: "other", label: "Other" },
  { key: "international", label: "International" },
];
const emptySplit = (): Split => ({
  large: 0,
  mid: 0,
  small: 0,
  other: 0,
  international: 0,
});
const moneyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const money = (n: number) => moneyFormatter.format(n);
const pct = (n: number) => `${n.toFixed(2)}%`;
const date = (s: string | null) =>
  s
    ? new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(`${s}T00:00:00`))
    : "Not available";

function Pagination({
  page,
  total,
  size,
  onChange,
  label,
}: {
  page: number;
  total: number;
  size: number;
  onChange: (p: number) => void;
  label: string;
}) {
  if (total <= size) return null;
  const current = Math.min(page, Math.max(0, Math.ceil(total / size) - 1));
  return (
    <nav className="pagination" aria-label={label}>
      <button
        className="quiet-button"
        disabled={current === 0}
        onClick={() => onChange(current - 1)}
        aria-label={`Previous ${label}`}
      >
        Previous
      </button>
      <span>
        {current * size + 1} to {Math.min(total, (current + 1) * size)} of{" "}
        {total}
      </span>
      <button
        className="quiet-button"
        disabled={(current + 1) * size >= total}
        onClick={() => onChange(current + 1)}
        aria-label={`Next ${label}`}
      >
        Next
      </button>
    </nav>
  );
}
const offset = (page: number, total: number, size: number) =>
  Math.min(page, Math.max(0, Math.ceil(total / size) - 1)) * size;

function useOverlap(
  idsKey: string,
  funds: FundStockRecord[],
  enabled: boolean,
) {
  const [state, setState] = useState<{ key: string; pairs: FundOverlap[] }>({
    key: "",
    pairs: [],
  });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false,
      worker: Worker | undefined;
    const ids = JSON.parse(idsKey) as string[],
      selected = new Set(ids),
      sources = funds.filter((f) => selected.has(f.id));
    const finish = (pairs: FundOverlap[]) => {
      if (!cancelled) setState({ key: idsKey, pairs });
    };
    const fallback = () => {
      if (!cancelled) finish(pairwiseStockOverlap(ids, sources));
    };
    // Start after paint. Large pair matrices run off the main thread.
    const timer = setTimeout(() => {
      if (ids.length <= 20) {
        fallback();
        return;
      }
      try {
        worker = new Worker(
          new URL("../lib/overlap.worker.ts", import.meta.url),
          { type: "module" },
        );
        worker.onmessage = (event) =>
          event.data.error ? fallback() : finish(event.data.pairs);
        worker.onerror = () => {
          worker?.terminate();
          fallback();
        };
        worker.postMessage({ ids, funds: sources });
      } catch {
        fallback();
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [idsKey, funds, enabled]);
  return {
    pairs: state.key === idsKey ? state.pairs : [],
    pending: enabled && state.key !== idsKey,
  };
}

function Bar({ split, missing = 0 }: { split: Split; missing?: number }) {
  return (
    <div
      className="allocation-bar"
      role="img"
      aria-label={[
        ...buckets.map(({ key, label }) => `${label}: ${pct(split[key])}`),
        `Uncovered: ${pct(missing)}`,
      ].join(", ")}
    >
      {buckets.map(
        ({ key }) =>
          split[key] > 0 && (
            <span
              key={key}
              className={key}
              style={{ flex: split[key] }}
              title={`${key}: ${pct(split[key])}`}
            >{split[key] >= 9 && <b>{split[key].toFixed(1)}%</b>}</span>
          ),
      )}
      {missing > 0 && (
        <span
          className="uncovered"
          style={{ flex: missing }}
          title={`Data pending: ${pct(missing)}`}
        />
      )}
    </div>
  );
}

function FundSearch({
  funds,
  selected,
  onAdd,
}: {
  funds: Fund[];
  selected: Selection[];
  onAdd: (fund: Fund) => void;
}) {
  const [query, setQuery] = useState(""),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null),
    id = useId();
  const matches = useMemo(() => searchFunds(funds, query), [funds, query]),
    visible = matches.slice(0, 80);
  const choose = (fund: Fund) => {
    onAdd(fund);
    setQuery("");
    setOpen(false);
    setActive(0);
    // Dismiss the software keyboard after selection so the comparison is visible.
    if (window.matchMedia("(pointer: coarse)").matches) input.current?.blur();
    else input.current?.focus();
  };
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    // Scroll only the options, never the page behind the picker.
    const container = list.current;
    const option = container?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!open || !container || !option) return;
    const bounds = container.getBoundingClientRect();
    const item = option.getBoundingClientRect();
    if (item.top < bounds.top) container.scrollTop -= bounds.top - item.top;
    else if (item.bottom > bounds.bottom) container.scrollTop += item.bottom - bounds.bottom;
  }, [active, open]);
  return (
    <div
      className="picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <div className={`search-field ${open ? "is-open" : ""}`}>
        <Search size={18} />
        <input
          ref={input}
          value={query}
          role="combobox"
          aria-label="Search funds"
          enterKeyHint="search"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={id}
          aria-activedescendant={
            open && visible[active] ? `${id}-${active}` : undefined
          }
          placeholder="Search any fund or AMC…"
          autoComplete="off"
          maxLength={200}
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                setActive(0);
              } else
                setActive((a) =>
                  Math.max(
                    0,
                    Math.min(
                      visible.length - 1,
                      a + (e.key === "ArrowDown" ? 1 : -1),
                    ),
                  ),
                );
            }
            if (
              e.key === "Enter" &&
              !e.nativeEvent.isComposing &&
              open &&
              visible[active]
            ) {
              e.preventDefault();
              choose(visible[active]);
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setOpen(false);
            }
          }}
        />
        <kbd>
          <Command size={11} />K
        </kbd>
      </div>
      {open && (
        <div className="picker-popover">
          <div className="picker-label">
            {query ? `${matches.length} matches` : "Popular by AUM"}
            <span>↑ ↓ to navigate</span>
          </div>
          <div
            ref={list}
            id={id}
            className="picker-options"
            role="listbox"
            aria-label="Matching funds"
          >
            {visible.map((fund, index) => (
              <div
                key={fund.id}
                id={`${id}-${index}`}
                data-index={index}
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                className={`picker-option ${index === active ? "active" : ""}`}
                onPointerDown={(e) => e.preventDefault()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    choose(fund);
                  }
                }}
                onClick={() => choose(fund)}
              >
                <span className="mini-mark">{fund.amc.slice(0, 1)}</span>
                <span className="option-copy">
                  <strong>{fund.name}</strong>
                  <small>
                    {fund.aumRank ? `#${fund.aumRank} · ` : ""}
                    {fund.category}
                  </small>
                </span>
                {selected.some((r) => r.fund.id === fund.id) ? (
                  <Check size={17} />
                ) : (
                  <Plus size={17} />
                )}
              </div>
            ))}
            {!visible.length && (
              <p className="picker-empty">
                No match. Try “HDFC flexicap” or the full scheme name. Overseas
                funds are excluded.
              </p>
            )}
          </div>
          {matches.length > 80 && (
            <div className="picker-label">
              Showing 80 of {matches.length}. Type to narrow the list.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StockPanel({
  selections,
  stockFunds,
  weighted,
  snapshotLabel,
  overlap = false,
  pair,
}: {
  overlap?: boolean;
  pair?: [string, string] | null;
  selections: Selection[];
  stockFunds: FundStockRecord[];
  weighted: boolean;
  snapshotLabel: string;
}) {
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [expanded, setExpanded] = useState<string | null>(null);
  const result = useMemo(
    () =>
      aggregateStockLookthrough(
        selections.map((r) => ({
          fundId: r.fund.id,
          value: weighted ? (validValue(r.value) ?? 0) : 1,
        })),
        stockFunds,
      ),
    [selections, stockFunds, weighted],
  );
  const sourceMap = useMemo(
    () => new Map(stockFunds.map((f) => [f.id, f])),
    [stockFunds],
  );
  const filtered = result.stocks.filter(
    (s) =>
      (!overlap || s.fundCount > 1) &&
      (!pair || pair.every(id => s.fundWeights[id] !== undefined)) &&
      `${s.name} ${s.isin}`.toLowerCase().includes(query.toLowerCase()),
  );
  const missing = selections.filter((r) => !sourceMap.has(r.fund.id)),
    single = selections.length === 1;
  const limitedPrecision = selections.filter(
    (r) => (sourceMap.get(r.fund.id)?.audit?.unquantifiedEquityCount ?? 0) > 0,
  );
  const unclassifiedPositions = selections.filter(
    (r) => (sourceMap.get(r.fund.id)?.audit?.unclassifiedListedWeight ?? 0) > 0,
  );
  return (
    <section className="stock-panel">
      <div className="section-heading">
        <div>
          <h2>
            {overlap
              ? "The stocks you own more than once"
              : single
                ? "Inside this fund"
                : weighted
                  ? "Your underlying stocks"
                  : "Every stock, across your funds"}
          </h2>
          <p>
            {single
              ? "Disclosed company weights as a share of this fund’s NAV."
              : weighted
              ? "Estimated stock exposure as a share of your full entered portfolio, not company ownership."
              : "Disclosed stock weights are shown per fund. No investment values needed."}
          </p>
        </div>
        <span className="count-pill">
          {filtered.length} stock{filtered.length === 1 ? "" : "s"}
        </span>
      </div>
      <div className="coverage-note">
        <Database size={15} />
        <span>
          Stock files available for{" "}
          <strong>
            {selections.length - missing.length} of {selections.length} selected
            funds
          </strong>
          {weighted
            ? ` · Listed shares account for ${pct(result.knownStockExposurePct)} of ${single ? "this fund’s NAV" : "your portfolio"}.`
            : "."}{" "}
          Cash, debt, derivatives, separate arbitrage sleeves, overseas and
          unlisted assets are not included in this stock view.
        </span>
      </div>
      {!!missing.length && (
        <details className="notice">
          <summary>
            {missing.length} fund{missing.length > 1 ? "s" : ""} without stock
            data. Results are partial
          </summary>
          <p>
            {missing.map((r) => r.fund.name).join("; ")}. Missing holdings are
            unknown, not zero.
          </p>
        </details>
      )}
      {limitedPrecision.length > 0 && (
        <p className="notice">
          Some tiny positions have no numeric source weight in{" "}
          {limitedPrecision.map((r) => r.fund.name).join(", ")}. They are
          excluded from weighted totals and overlap percentages, so these are
          lower bounds.
        </p>
      )}
      {unclassifiedPositions.length > 0 && (
        <p className="notice">
          Some listed positions in{" "}
          {unclassifiedPositions.map((r) => r.fund.name).join(", ")} have no
          usable equity ISIN. Their disclosed weights remain in Other and are
          excluded from stock totals and overlap.
        </p>
      )}
      <div className="table-toolbar">
        <div className="stock-search">
          <Search size={16} />
          <input
            aria-label="Search stocks"
            enterKeyHint="search"
            type="search"
            placeholder="Find a company or ISIN"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
        </div>
        <span>{snapshotLabel} disclosures</span>
      </div>
      <div
        className="table-scroll"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A horizontal scroll region must be keyboard reachable.
        tabIndex={0}
        role="region"
        aria-label="Stock holdings table"
      >
        <table className={`stocks-table ${weighted ? "is-weighted" : ""}`}>
          <thead>
            <tr>
              <th>Company</th>
              <th>Held in</th>
              <th>
                {single
                  ? "% of fund NAV"
                  : weighted
                    ? "% of portfolio"
                    : "Fund NAV weight range"}
              </th>
              {weighted && <th>Estimated value</th>}
              <th>
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered
              .slice(
                offset(page, filtered.length, 12),
                offset(page, filtered.length, 12) + 12,
              )
              .map((stock) => (
                <StockRow
                  key={stock.isin}
                  stock={stock}
                  weighted={weighted}
                  single={single}
                  selections={selections}
                  sourceMap={sourceMap}
                  expanded={expanded === stock.isin}
                  onToggle={() =>
                    setExpanded(expanded === stock.isin ? null : stock.isin)
                  }
                />
              ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && (
        <div className="inline-empty">
          <Layers3 size={27} />
          <h3>
            {query
              ? "No matching stock"
              : overlap && selections.length < 2
                ? "Add another fund to find common stocks"
                : overlap
                  ? "No common stocks in the available files"
                  : "Stock holdings haven’t been added for these funds yet"}
          </h3>
          <p>
            {overlap
              ? "Only stocks appearing in two or more selected funds show here."
              : "Cap data and stock-level data have separate coverage."}
          </p>
        </div>
      )}
      <Pagination
        page={page}
        total={filtered.length}
        size={12}
        onChange={setPage}
        label="stock rows"
      />
      <p className="fine-print">
        Holdings are matched by ISIN. Monthly snapshots are estimates, not live
        positions. Click a stock to see each fund’s contribution.
      </p>
    </section>
  );
}
function FocusOverlap({selections,stockFunds,weighted,onExplore}: {selections:Selection[];stockFunds:FundStockRecord[];weighted:boolean;onExplore:(pair:[string,string])=>void}) {
  const [page,setPage] = useState(0);
  const idsKey = JSON.stringify(selections.map(r=>r.fund.id).sort());
  const {pairs,pending} = useOverlap(idsKey,stockFunds,selections.length > 1);
  const visible = pairs;
  const shared = useMemo(() => {
    if(!weighted) return null;
    const result = aggregateStockLookthrough(selections.map(r=>({fundId:r.fund.id,value:validValue(r.value)??0})),stockFunds);
    return result.stocks.filter(s=>s.fundCount>1).reduce((n,s)=>n+s.portfolioPct,0);
  },[selections,stockFunds,weighted]);
  return <aside className="focus-overlap" aria-label="Fund overlap percentages">
    <div className="section-heading"><div><h2>Where your funds overlap</h2><p>All selected funds. Click a pair to see its shared stocks.</p><span className="sr-only">The stocks you own more than once</span></div><Layers3 size={18}/></div>
    {shared !== null && selections.length > 1 && <div className="shared-stat"><strong>{pct(shared)}</strong><span>of your whole portfolio is in stocks held by more than one selected fund.</span></div>}
    {pending ? <p role="status" className="fine-print">Calculating overlaps...</p> : selections.length < 2 ? <div className="overlap-empty"><Layers3 size={24}/><h3>What do your funds share?</h3><p>Add another fund to compare common stock allocations. No amounts needed.</p></div> : !visible.length ? <p className="notice">Not enough verified stock data to compare these funds.</p> : <div className="pair-list">{visible.slice(offset(page,visible.length,6),offset(page,visible.length,6)+6).map(pair=><div className="pair-row" key={pair.firstId+pair.secondId}><div><strong>{pair.firstName}</strong><span>with {pair.secondName}</span></div><div className="pair-metric"><strong>{pct(pair.overlapPct)}</strong><button className="pair-explore" onClick={() => onExplore([pair.firstId,pair.secondId])} aria-label={`Show ${pair.commonStocks} stocks shared by ${pair.firstName} and ${pair.secondName}`}>{pair.commonStocks} shared stocks <ArrowRight size={12}/></button></div><div className="pair-bar"><i style={{width:`${Math.min(100,pair.overlapPct)}%`}}/></div></div>)}</div>}
    <Pagination page={page} total={visible.length} size={6} onChange={setPage} label="fund pairs"/>
    <details className="overlap-method"><summary>How is overlap calculated?</summary><p>For each shared ISIN, we add the lower weight from the two funds. A 30% overlap means 30% of each fund’s NAV is in matching stock allocations, not that you own 30% of a company. Cash and other assets are excluded. Incomplete source weights make these figures lower bounds.</p></details>
  </aside>;
}

function StockRow({
  stock,
  weighted,
  single,
  selections,
  sourceMap,
  expanded,
  onToggle,
}: {
  stock: ReturnType<typeof aggregateStockLookthrough>["stocks"][number];
  weighted: boolean;
  single: boolean;
  selections: Selection[];
  sourceMap: Map<string, FundStockRecord>;
  expanded: boolean;
  onToggle: () => void;
}) {
  const contributors = selections
    .filter((r) => stock.fundWeights[r.fund.id] !== undefined)
    .map((r) => ({ ...r, weight: stock.fundWeights[r.fund.id] ?? 0 }));
  return (
    <>
      <tr className="stock-entry">
        <td>
          <button
            className="company"
            onClick={onToggle}
            aria-expanded={expanded}
          >
            <span className="company-mark">{stock.name.slice(0, 1)}</span>
            <span>
              <strong>{stock.name}</strong>
              <small>{stock.isin}{weighted && <span className="mobile-hold-count"> · {contributors.length} {contributors.length === 1 ? "fund" : "funds"}</span>}</small>
            </span>
          </button>
        </td>
        <td>
          <span className={`held-pill ${stock.fundCount > 1 ? "shared" : ""}`}>
            {stock.fundCount} fund{stock.fundCount > 1 ? "s" : ""}
          </span>
        </td>
        <td className="numeric" data-label={weighted ? "Portfolio share" : single ? "Fund NAV" : "NAV weight"}>
          {weighted ? (
            pct(stock.portfolioPct)
          ) : single || contributors.length === 1 ? (
            pct(contributors[0]?.weight ?? 0)
          ) : (
            <button className="text-button" onClick={onToggle}>
              {pct(Math.min(...contributors.map((r) => r.weight)))} to{" "}
              {pct(Math.max(...contributors.map((r) => r.weight)))}
            </button>
          )}
        </td>
        {weighted && <td className="numeric" data-label="Estimated value">{money(stock.value)}</td>}
        <td>
          <button
            className="icon-button"
            aria-label={`${expanded ? "Hide" : "Show"} contributions for ${stock.name}`}
            aria-expanded={expanded}
            onClick={onToggle}
          >
            <ChevronDown size={16} className={expanded ? "rotated" : ""} />
          </button>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={weighted ? 5 : 4} className="contribution-cell">
            <div className="contributions">
              {contributors.map((r) => (
                <div key={r.fund.id}>
                  <span>
                    {sourceMap.get(r.fund.id)?.source?.url ? (
                      <a
                        className="source-link"
                        href={sourceMap.get(r.fund.id)!.source!.url}
                        target="_blank"
                        rel="noreferrer"
                        title="Official AMC holdings Excel"
                      >
                        {r.fund.name} <ArrowUpRight size={13} />
                      </a>
                    ) : (
                      r.fund.name
                    )}
                  </span>
                  <strong>
                    {pct(r.weight)} of fund NAV
                    {weighted
                      ? ` · ${money(((validValue(r.value) ?? 0) * r.weight) / 100)}`
                      : ""}
                  </strong>
                </div>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export default function Home() {
  const [funds, setFunds] = useState<Fund[]>([]),
    [stockFunds, setStockFunds] = useState<FundStockRecord[]>([]);
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [fundListOpen, setFundListOpen] = useState(false);
  const [stockScope, setStockScope] = useState<"focus" | "all" | "shared">("focus");
  const [stockPair, setStockPair] = useState<[string, string] | null>(null);
  const stockHeading = useRef<HTMLDivElement>(null);
  const coveragePanel = useRef<HTMLElement>(null);
  const loader = useRef<ReturnType<typeof createStockLoader> | null>(null);
  if (!loader.current) loader.current = createStockLoader();
  const [stockState, setStockState] = useState<{key:string;status:"loading"|"ready"|"error"}>({key:"",status:"loading"});
  const stockIdsKey = JSON.stringify(selections.map(r => r.fund.id).sort());
  const focusHeading = useRef<HTMLElement>(null);
  const selectFocus = (id: string | null) => {
    setFocusId(id);
    setStockScope("focus");
    setStockPair(null);
    if (window.matchMedia("(max-width: 900px)").matches) {
      setFundListOpen(false);
      requestAnimationFrame(() => {
        focusHeading.current?.focus({preventScroll:true});
        focusHeading.current?.scrollIntoView({block:"start"});
      });
    }
  };
  const [methodologyOpen, setMethodologyOpen] = useState(false),
    [exchangeOpen, setExchangeOpen] = useState(false),
    [selectionPage, setSelectionPage] = useState(0);
  const [cleared, setCleared] = useState<Selection[]>([]);
  const [manifest, setManifest] = useState<DataManifest | null>(null),
    [retry, setRetry] = useState(0),
    [stockRetry, setStockRetry] = useState(0);
  const [bulkOpen, setBulkOpen] = useState(false),
    [bulk, setBulk] = useState(""),
    [review, setReview] = useState(false),
    [message, setMessage] = useState(""),
    [coverageOpen, setCoverageOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    fetchPublicJson("/data/runtime-manifest.json", controller.signal)
      .then(validateManifest)
      .then(async (m) => {
        const data = validateCatalogue(
          await fetchPublicJson(m.catalogueUrl, controller.signal),
          m.asOf,
        );
        if (data.funds.length !== m.stockFundCount || data.funds.some(f => !hasCaps(f) || !f.source)) {
          throw new Error("Incomplete disclosure catalogue");
        }
        if (!controller.signal.aborted) {
          setFunds(data.funds);
          setManifest(m);
          setError("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted || !cancelled)
          setError(
            "The fund catalogue could not load or failed validation. Retry to use a verified snapshot.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
        clearTimeout(timer);
      });
    let cancelled = false;
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [retry]);
  const stockRequestKey = (manifest?.asOf ?? "") + stockIdsKey;
  const stockError = stockState.key === stockRequestKey && stockState.status === "error";
  const stockLoading = stockState.key !== stockRequestKey || stockState.status === "loading";
  const wantsStocks = selections.length > 0;
  useEffect(() => {
    if (!manifest || !wantsStocks) return;
    let cancelled = false;
    setStockState({key:stockRequestKey,status:"loading"});
    loader.current!(manifest, JSON.parse(stockIdsKey) as string[])
      .then(records => {
        if (cancelled) return;
        setStockFunds(records);
        setStockState({key:stockRequestKey,status:"ready"});
      })
      .catch(() => {
        if (!cancelled) setStockState({key:stockRequestKey,status:"error"});
      });
    return () => { cancelled = true; };
  }, [manifest, wantsStocks, stockIdsKey, stockRequestKey, stockRetry]);
  const verified = funds.filter(hasCaps).length,
    ranked = funds.filter((f) => f.isRanked).length;
  const complete =
      selections.length > 0 &&
      selections.every((r) => validValue(r.value) !== null),
    totalValue = selections.reduce((n, r) => n + (validValue(r.value) ?? 0), 0);
  const hasAnyValue = selections.some((r) => r.value.trim() !== "");
  const weighted = complete && totalValue > 0,
    missingValues = selections.filter(
      (r) => validValue(r.value) === null,
    ).length;
  const aggregate = useMemo(() => {
    const split = emptySplit();
    let covered = 0;
    if (weighted)
      selections.forEach(({ fund, value }) => {
        if (!hasCaps(fund)) return;
        const amount = validValue(value) ?? 0;
        covered += amount;
        buckets.forEach(({ key }) => {
          split[key] += (fund[key]! * amount) / totalValue;
        });
      });
    return {
      split,
      missing: totalValue > 0 ? ((totalValue - covered) / totalValue) * 100 : 0,
    };
  }, [selections, totalValue, weighted]);
  const deferredBulk = useDeferredValue(bulk);
  const parsed = useMemo(
    () => parseBulkPortfolio(deferredBulk),
    [deferredBulk],
  );
  const bulkRows = useMemo(
    () =>
      parsed.rows
        .filter(
          (row) =>
            !parsed.issues.some((issue) => issue.sourceLine === row.sourceLine),
        )
        .map((row) => ({ ...row, fund: matchFund(funds, row.name) })),
    [parsed, funds],
  );
  const readyRows = bulkRows.filter(
    (r) =>
      r.fund &&
      (r.value === undefined || validValue(String(r.value)) !== null) &&
      !selections.some(
        (s) =>
          s.fund.id === r.fund!.id &&
          s.value.trim() &&
          validValue(s.value) === null,
      ),
  );
  const add = (fund: Fund) => {
    const existing = selections.findIndex((r) => r.fund.id === fund.id);
    const page = Math.floor((existing < 0 ? selections.length : existing) / 20);
    setSelectionPage(page);
    setSelections((rows) => mergeSelections(rows, [{ fund, value: "" }]));
    setFocusId(selections.length === 0 ? fund.id : null);
    setStockScope("focus");
    setStockPair(null);
    setCleared([]);
    setMessage(`${fund.name} selected`);
  };
  const focusSearch = () => {
    const input = document.querySelector<HTMLInputElement>('input[role="combobox"]');
    input?.focus();
    input?.scrollIntoView({ block: "center" });
  };
  const importRows = () => {
    try {
      const next = mergeSelections(
        selections,
        readyRows.map((r) => ({
          fund: r.fund!,
          value: r.value === undefined ? "" : String(r.value),
        })),
      );
      setSelections(next);
      setSelectionPage(0);
      setFocusId(null);
    } catch {
      setMessage(
        "An amount is too large to combine. Correct the input before importing.",
      );
      return;
    }
    const skipped = parsed.issues.length + bulkRows.length - readyRows.length;
    setMessage(
      `${readyRows.length} matched rows added. Duplicate fund values are summed.${skipped ? ` ${skipped} rows were not added. See import review.` : ""}`,
    );
    if (!skipped) {
      setBulkOpen(false);
      setBulk("");
      setReview(false);
    } else
      setBulk(
        remainingBulkInput(
          bulk,
          readyRows.map((r) => r.sourceLine),
        ),
      );
  };
  const spotlight = funds.find(
    (f) => f.name === "Nippon India Small Cap Fund" && hasCaps(f),
  );
  const snapshotLabel = manifest
    ? new Intl.DateTimeFormat("en-IN", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(manifest.asOf))
    : "Monthly";
  const classificationLabel = new Intl.DateTimeFormat("en-IN", {
    month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(manifest?.classificationAsOf ?? "2026-06-30"));
  const focusedRow = selections.find((row) => row.fund.id === focusId);
  const focusedFund = focusedRow?.fund;
  const focusRows = useMemo(() => focusedRow ? [focusedRow] : selections, [focusedRow, selections]);
  const focusValue = focusedRow ? validValue(focusedRow.value) ?? 0 : totalValue;
  const focusWeighted = focusedRow ? focusValue > 0 : weighted;
  const focusSplit = focusedFund ? hasCaps(focusedFund) ? focusedFund as Split : null : weighted ? aggregate.split : null;
  const focusMissing = focusedFund ? 0 : aggregate.missing;
  const activePair = stockPair?.every(id => selections.some(r => r.fund.id === id)) ? stockPair : null;
  const effectiveStockScope = selections.length < 2 ? "focus" : stockScope;
  return (
    <main>
      <div className="app-container">
        <div className="workspace-grid">
          <aside className={`fund-sidebar ${fundListOpen ? "fund-list-open" : ""} ${!selections.length ? "has-no-funds" : ""}`}>
            <div className="sidebar-brand">
              <a className="brand" href="./" aria-label="FundLens home"><BarChart3 size={22} />FundLens</a>
              <p>Know what your fund actually owns.</p>
            </div>
            <div className="sidebar-heading">
              <h2>
                Your funds <span>{selections.length}</span>
              </h2>
              <div className="input-actions">
                <button
                  className="quiet-button"
                  aria-expanded={exchangeOpen}
                  onClick={() => {
                    setExchangeOpen(!exchangeOpen);
                    setBulkOpen(false);
                  }}
                >
                  <Copy size={15} />
                  Copy to AI
                </button>
                <button
                  className="quiet-button"
                  onClick={() => {
                    setExchangeOpen(false);
                    setBulkOpen(!bulkOpen);
                    if (!bulkOpen) requestAnimationFrame(() => document.getElementById("bulk-input")?.focus());
                    setReview(false);
                  }}
                  id="bulk-control"
                  aria-expanded={bulkOpen}
                >
                  <ListFilter size={15} />
                  Bulk add
                </button>
              </div>
            </div>
            {exchangeOpen && (
              <ExchangePanel
                rows={selections}
                stocks={stockFunds}
                stocksAvailable={stockFunds.length > 0 && !stockError && !stockLoading}
                onClose={() => setExchangeOpen(false)}
              />
            )}
            <FundSearch funds={funds} selected={selections} onAdd={add} />
            {bulkOpen && (
              <section className="bulk-panel">
                <label htmlFor="bulk-input">
                  Paste fund names or a portfolio table
                </label>
                <textarea
                  id="bulk-input"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setBulkOpen(false);
                      document.getElementById("bulk-control")?.focus();
                    }
                  }}
                  rows={6}
                  maxLength={250001}
                  value={bulk}
                  onChange={(e) => {
                    setBulk(e.target.value);
                    setReview(false);
                  }}
                  placeholder="One fund per line, optionally followed by a tab and its current value"
                />
                <p>
                  Paste an AI Markdown table, a numbered list, CSV or Excel
                  columns. “Current value” is required for weighted results.
                  Duplicate amounts are added together.
                </p>
                <button
                  className="primary-button"
                  disabled={!bulk.trim() || loading || bulk !== deferredBulk}
                  onClick={() => setReview(true)}
                >
                  Review matches <ArrowRight size={15} />
                </button>
                {review && (
                  <div className="bulk-review">
                    <strong>
                      {readyRows.length} matched ·{" "}
                      {bulkRows.length -
                        readyRows.length +
                        parsed.issues.length}{" "}
                      need attention
                    </strong>
                    {bulkRows.slice(0, 50).map((row, i) => (
                      <div
                        key={i}
                        className={`review-row ${row.fund ? "" : "unresolved"}`}
                      >
                        <span>
                          {row.fund ? (
                            <Check size={14} />
                          ) : (
                            <CircleHelp size={14} />
                          )}
                          {row.name}
                        </span>
                        <small>
                          {!row.fund
                            ? "No unique match. Edit the name"
                            : selections.some(
                                  (s) =>
                                    s.fund.id === row.fund!.id &&
                                    s.value.trim() &&
                                    validValue(s.value) === null,
                                )
                              ? "Correct the selected fund’s amount first"
                              : row.value !== undefined &&
                                  validValue(String(row.value)) === null
                                ? "Invalid amount. Correct it"
                                : row.value === undefined
                                  ? "No amount"
                                  : money(row.value)}
                        </small>
                      </div>
                    ))}
                    {bulkRows.length > 50 && (
                      <p>
                        Showing the first 50 review rows. All valid matches are
                        included when you add them.
                      </p>
                    )}
                    {parsed.issues.slice(0, 50).map((issue, i) => (
                      <p className="input-error" key={i}>
                        Line {issue.sourceLine}: {issue.message}
                      </p>
                    ))}
                    <button
                      className="primary-button"
                      disabled={!readyRows.length}
                      onClick={importRows}
                    >
                      Add {readyRows.length} matched rows
                    </button>
                  </div>
                )}
              </section>
            )}
            <p className="input-hint">
              Start with fund names. Add current values to see where your money sits.
            </p>
            {!!selections.length && <button className="mobile-funds-toggle" aria-expanded={fundListOpen} aria-controls="selected-fund-editor" onClick={() => setFundListOpen(!fundListOpen)}>
              <Layers3 size={16}/><span>{selections.length} selected · {fundListOpen ? "Hide funds" : "Edit funds & values"}</span><ChevronDown size={16} className={fundListOpen ? "rotated" : ""}/>
            </button>}
            <button className={`portfolio-focus ${!selections.length ? "no-selection" : ""} ${!focusedFund ? "is-active" : ""}`} aria-pressed={!focusedFund} onClick={() => selectFocus(null)}>
              <span><Layers3 size={16} />{weighted ? "Portfolio & overlap" : "Compare & overlap"} <small>{selections.length}</small></span>
              {weighted && <Bar split={aggregate.split} missing={aggregate.missing} />}
            </button>
            <div id="selected-fund-editor" className="selected-fund-editor">
            <div className="selected-funds">
              {selections
                .slice(
                  offset(selectionPage, selections.length, 20),
                  offset(selectionPage, selections.length, 20) + 20,
                )
                .map(({ fund, value }, i) => (
                  <div className={`selected-fund ${focusId === fund.id ? "is-active" : ""}`} key={fund.id}>
                    <div className="selected-fund-top">
                      <span className="fund-number">
                        {String(
                          offset(selectionPage, selections.length, 20) + i + 1,
                        ).padStart(2, "0")}
                      </span>
                      <div>
                        <button className="fund-focus" aria-pressed={focusId === fund.id} onClick={() => selectFocus(fund.id)}>{fund.name}</button>
                        <small>{weighted ? pct((validValue(value)! / totalValue) * 100) + " of portfolio" : fund.category}</small>
                      </div>
                      <button
                        className="icon-button"
                        aria-label={`Remove ${fund.name}`}
                        onClick={() =>
                          setSelections((rows) =>
                            rows.filter((r) => r.fund.id !== fund.id),
                          )
                        }
                      >
                        <X size={16} />
                      </button>
                    </div>
                    {hasCaps(fund) && <Bar split={fund as Split} />}
                    <div className="value-field">
                      <label htmlFor={`value-${fund.id}`}>
                        Current value <span>(optional)</span>
                      </label>
                      <div>
                        <span>₹</span>
                        <input
                          id={`value-${fund.id}`}
                          aria-label={`Current value for ${fund.name}`}
                          aria-invalid={
                            value.trim() !== "" && validValue(value) === null
                          }
                          value={value}
                          placeholder="e.g. 5 lakh"
                          maxLength={40}
                          onChange={(e) => {
                            const next = e.target.value;
                            setSelections((rows) =>
                              rows.map((r) =>
                                r.fund.id === fund.id
                                  ? { ...r, value: next }
                                  : r,
                              ),
                            );
                          }}
                        />
                      </div>
                      {value.trim() && validValue(value) === null && (
                        <small className="input-error">
                          Enter a valid, non-negative amount.
                        </small>
                      )}
                    </div>
                  </div>
                ))}
            </div>
            <Pagination
              page={selectionPage}
              total={selections.length}
              size={20}
              onChange={setSelectionPage}
              label="selected funds"
            />
            {!selections.length && cleared.length > 0 && (
              <button
                className="text-button"
                onClick={() => {
                  setSelections(cleared);
                  setCleared([]);
                  setSelectionPage(0);
                  setMessage("Selection restored.");
                }}
              >
                Undo clear ({cleared.length} funds)
              </button>
            )}
            {!!selections.length && (
              <button className="mobile-show-analysis primary-button" onClick={() => selectFocus(null)}>
                See comparison <ArrowRight size={16} />
              </button>
            )}
            {!!selections.length && (
              <div className="selection-footer">
                <span>
                  {hasAnyValue
                    ? `${money(totalValue)} entered`
                    : `${selections.length} fund${selections.length === 1 ? "" : "s"} selected`}
                </span>
                <button
                  className="text-button"
                  onClick={() => {
                    setCleared(selections);
                    setSelections([]);
                    setMessage(
                      "Selection cleared. You can undo this until you add a fund or reload.",
                    );
                  }}
                >
                  Clear all
                </button>
              </div>
            )}
            </div>
            <div className="sidebar-data">
              <span className="snapshot"><span />{snapshotLabel} disclosures</span>
              <button className="text-button" onClick={() => {setCoverageOpen(!coverageOpen);window.scrollTo({top:0});}} aria-expanded={coverageOpen}>
                {funds.length || "..."} schemes · View coverage <ArrowUpRight size={13} />
              </button>
            </div>
            <div className="privacy-note">
              <Shield size={15} />
              <p>
                No portfolio data is stored.
                <br />
                <span>Calculations happen in your browser.</span>
              </p>
            </div>
          </aside>
          <div className="analysis-workspace">

        {coverageOpen && (
          <section className="coverage-panel" ref={coveragePanel}>
            <div className="section-heading">
              <h2>Data coverage</h2>
              <button
                className="icon-button"
                aria-label="Close data coverage"
                onClick={() => setCoverageOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="coverage-grid">
              <div>
                <strong>{ranked}</strong>
                <span>Ranked funds searchable</span>
              </div>
              <div>
                <strong>{verified}</strong>
                <span>Funds with cap breakdowns</span>
              </div>
              <div>
                <strong>{manifest?.stockFundCount ?? "…"}</strong>
                <span>Funds with stock-level data</span>
              </div>
            </div>
            <p>
              Holdings update every month after fund houses publish their portfolios and the data passes validation.{" "}
              This release covers {new Set(funds.map(f => f.amc)).size} fund houses as of {date(manifest?.asOf ?? null)}.
              Each searchable scheme has both an allocation breakdown and stock holdings for that date.
              Open a fund to see its original disclosure.
            </p>
            {manifest?.asOf === "2026-11-30" && <p>
              This snapshot excludes 14 Mahindra Manulife schemes without a verified November workbook and the Sundaram Long Term Micro Cap
              Tax Advantage Fund Series III, which was absent from the November portfolio.
              No holdings were carried forward from earlier months.
            </p>}
            <p>
              Scheme selection uses April–June 2026 average assets for domestic active equity, ELSS
              and equity index funds. Plans and options are grouped into scheme families.
              The ranking excludes ETFs, overseas, hybrid and debt schemes.
              Market cap categories use AMFI’s {classificationLabel} classification.
            </p>
            <a
              className="source-link"
              href="https://www.amfiindia.com/aum-data/average-aum"
              target="_blank"
              rel="noreferrer"
            >
              AMFI ranking source <ArrowUpRight size={14} />
            </a>{" "}
            <a className="source-link" target="_blank" rel="noreferrer"
              href={manifest?.classificationUrl ?? "https://www.amfiindia.com/otherdata/categorisation-of-stocks"}>
              Market cap classification <ArrowUpRight size={14} />
            </a>
          </section>
        )}
        {error && (
          <div role="alert" className="notice">
            {error}
            <button
              className="quiet-button"
              onClick={() => {
                setLoading(true);
                setError("");
                setRetry((n) => n + 1);
              }}
            >
              Retry catalogue
            </button>
          </div>
        )}
            <header className="focus-heading" ref={focusHeading} tabIndex={-1}>
              <div className="focus-kicker"><span className="eyebrow">{focusedFund ? "SCHEME DETAIL" : weighted ? "WHOLE PORTFOLIO" : "COMPARE FUNDS"}</span><span className="snapshot">{snapshotLabel}</span></div>
              <h1>{focusedFund?.name ?? (selections.length ? weighted ? "Your portfolio" : "Your funds, side by side" : "What do your funds own?")}</h1>
              <p className="focus-verdict">{focusedFund && focusSplit
                ? `${pct(focusSplit.large)} large cap · ${pct(focusSplit.mid)} mid cap · ${pct(focusSplit.small)} small cap`
                : weighted ? `${money(totalValue)} across ${selections.length} funds. Here is where your money actually sits.`
                : selections.length ? "Compare allocations and shared stocks below. Add current values only for a money-weighted portfolio."
                : "Search for a fund to see its large-, mid- and small-cap mix. Add another to find the stocks they share."}</p>
              <div className="focus-meta">
                <span>{focusedFund ? focusedFund.category : `${funds.length || "…"} schemes · AMC disclosures as of ${manifest ? date(manifest.asOf) : "…"}`}</span>
                {focusedFund?.asOf && <span>Holdings: {date(focusedFund.asOf)}</span>}
                {focusedFund?.source?.url && <a className="source-link" href={focusedFund.source.url} target="_blank" rel="noreferrer">AMC source <ArrowUpRight size={14} /></a>}
                {focusedFund?.source?.underlyingSources?.map(source => <a className="source-link" key={source.url} href={source.url} target="_blank" rel="noreferrer">Underlying ETF <ArrowUpRight size={14} /></a>)}
              </div>
            </header>
            <div className="analysis-body">
              {!focusedFund && hasAnyValue && !!selections.length && !weighted && <div className="notice"><CircleHelp size={16} /><span>{missingValues ? `Add a valid current value to ${missingValues} fund${missingValues > 1 ? "s" : ""} to calculate portfolio percentages.` : "Portfolio total must be greater than zero."} Blank amounts are never assumed equal.</span></div>}
              {focusSplit && <section className="focus-allocation" aria-label="Market cap allocation">
                <Bar split={focusSplit} missing={focusMissing} />
                <div className="cap-metrics">
                  {buckets.map(({key,label}) => <div key={key} style={{borderTopColor:`var(--${key})`}}>
                    <span>{label}</span><strong>{pct(focusSplit[key])}</strong>
                    {focusWeighted && <small>{money(focusValue * focusSplit[key] / 100)}</small>}
                  </div>)}
                </div>
                {focusMissing > 0 && <p className="input-error">{pct(focusMissing)} of portfolio value has no cap data. Missing exposure is not redistributed.</p>}
                {focusSplit.other < 0 && <p className="fine-print">Other includes net payables. The bar shows positive exposures; signed percentages above are not renormalised.</p>}
              </section>}
              {focusedFund && !focusSplit && <div className="notice">{focusedFund.pendingReason ?? "The official cap breakdown is not verified yet. The fund category is not used to guess its allocation."}</div>}
              {!focusedFund && selections.length > 0 && !weighted && <section className="mix-comparison" aria-label="Compare fund allocations">
                <div className="section-heading"><h2>The mix behind each label</h2><span className="count-pill">% of fund NAV</span></div>
                {selections.slice(offset(selectionPage,selections.length,20),offset(selectionPage,selections.length,20)+20).map(({fund}) => <button className="mix-row" key={fund.id} onClick={() => selectFocus(fund.id)}>
                  <span>{fund.name}<ArrowUpRight size={14}/></span>
                  {hasCaps(fund) ? <div className="comparison-values"><Bar split={fund as Split}/><div className="comparison-percentages">{buckets.map(({key,label}) => <span key={key}><small><i className={key}/>{label}</small><strong>{pct(fund[key]!)}</strong></span>)}</div></div> : <small>Breakdown not yet verified</small>}
                </button>)}
                <div className="mix-legend">{buckets.map(({key,label}) => <span key={key}><i className={key}/>{label}</span>)}</div>
                <Pagination page={selectionPage} total={selections.length} size={20} onChange={setSelectionPage} label="fund allocation comparisons"/>
              </section>}
              {!selections.length ? <section className="focus-empty">
                <div className="empty-intro"><h2>See your exposure in rupees</h2><p>Enter each fund’s current value or paste names and amounts with <strong>Bulk add</strong>. Leave amounts blank to compare holdings only.</p><p className="landing-paste-hint">Holdings update every month after the disclosures are verified.</p><button className="primary-button" onClick={focusSearch} disabled={loading || !!error}>{loading ? "Loading catalogue..." : "Search funds"}<ArrowRight size={16}/></button></div>
                {spotlight && <div className="example-card"><div className="example-label">INSIDE A SMALL-CAP FUND</div><h3>{spotlight.name}</h3><div className="example-stat">{spotlight.small!.toFixed(1)}<span>% small cap</span></div><Bar split={spotlight as Split}/><p className="fine-print">The remaining allocation can include larger companies, cash and other assets.</p><div className="example-bottom"><small>{date(spotlight.asOf)} · % of NAV</small><button className="text-button" onClick={() => add(spotlight)}>See the breakdown <ArrowUpRight size={14}/></button></div></div>}
              </section> : stockLoading ? <div className="notice" role="status">Loading stock holdings...</div> : stockError ? <div className="notice" role="alert">The stock file could not load or failed validation.<button className="quiet-button" onClick={() => {setStockState({key:stockRequestKey,status:"loading"});setStockRetry(n=>n+1);}}>Retry stock data</button></div> : <div className="focus-details">
                <div ref={stockHeading} className="stock-workspace">
                  {selections.length > 1 && <nav className="stock-scope" aria-label="Stock view">
                    {focusedFund && <button aria-pressed={stockScope === "focus"} onClick={() => {setStockScope("focus");setStockPair(null);}}>This fund</button>}
                    <button aria-pressed={stockScope !== "shared" && (!focusedFund || stockScope === "all")} onClick={() => {setStockScope("all");setStockPair(null);}}>All selected funds</button>
                    <button aria-pressed={stockScope === "shared"} onClick={() => {setStockScope("shared");setStockPair(null);}}>Shared stocks</button>
                  </nav>}
                  {activePair && <div className="pair-selection"><span>Common to {selections.find(r=>r.fund.id===activePair[0])?.fund.name} and {selections.find(r=>r.fund.id===activePair[1])?.fund.name}</span><button className="text-button" onClick={() => setStockPair(null)}>All shared stocks</button></div>}
                  <StockPanel key={effectiveStockScope + (focusedFund?.id ?? "all") + (activePair?.join(",") ?? "")} snapshotLabel={snapshotLabel} selections={effectiveStockScope === "focus" ? focusRows : selections} stockFunds={stockFunds} weighted={effectiveStockScope === "focus" ? focusWeighted : weighted} overlap={effectiveStockScope === "shared"} pair={activePair}/>
                </div>
                <FocusOverlap selections={selections} stockFunds={stockFunds} weighted={weighted} onExplore={pair => {setStockScope("shared");setStockPair(pair);stockHeading.current?.scrollIntoView({block:"start"});}}/>
              </div>}
            </div>
        <footer className="methodology">
          <p className="mobile-privacy">No portfolio data is stored. Calculations happen in your browser.</p>
          <button className="text-button mobile-coverage" aria-expanded={coverageOpen} onClick={() => {setCoverageOpen(!coverageOpen);if (!coverageOpen) requestAnimationFrame(() => coveragePanel.current?.scrollIntoView({block:"start"}));}}>{funds.length || "..."} schemes · {coverageOpen ? "Hide coverage" : "View coverage"} <ArrowUpRight size={13}/></button>
          <div className="methodology-control">
            <button
              type="button"
              aria-expanded={methodologyOpen}
              aria-controls="methodology-content"
              onClick={() => setMethodologyOpen((open) => !open)}
            >
              <CircleHelp size={17} />
              How the numbers work
              <ChevronDown
                size={16}
                className={methodologyOpen ? "rotated" : ""}
              />
            </button>
            <span>FundLens · {snapshotLabel} disclosures</span>
          </div>
          {methodologyOpen && (
            <section
              id="methodology-content"
              aria-label="Calculation methodology"
              className="methodology-content"
            >
              <div>
                <h3>Market caps</h3>
                <p>
                  Official AMC breakdowns or domestic equity ISINs matched to
                  AMFI’s {classificationLabel} classification. Large cap: ranks 1 to 100.
                  Mid cap: 101 to 250. Small cap: 251 onward. Other includes
                  cash, debt, derivatives and unclassified assets. Negative
                  Other can represent net payables. Separately identified
                  overseas assets are International.
                </p>
              </div>
              <div>
                <h3>Stock exposure and overlap</h3>
                <p>
                  Portfolio exposure adds each current fund value multiplied by
                  its stock weight, then divides by your full entered portfolio
                  value. Pair overlap adds the lower NAV weight for each shared
                  ISIN. These are exposures through funds, not ownership
                  percentages of a company. Separate arbitrage sleeves, debt,
                  cash and foreign shares are excluded from stock comparisons.
                  Reviewed single-ETF FoFs use the FoF’s ETF allocation multiplied
                  by the underlying ETF’s same-month stock weights. Both source
                  files are linked; cash and payables are not renormalised away.
                </p>
              </div>
              <div>
                <h3>Coverage and privacy</h3>
                <p>
                  Missing funds stay in the portfolio denominator. No
                  equal-weight assumption is made when amounts are blank. Source
                  precision limits and missing holdings can make stock figures
                  lower bounds. Monthly snapshots are not live positions or
                  investment advice. Portfolio inputs exist only in this page’s
                  memory and are cleared on reload.
                </p>
              </div>
            </section>
          )}
        </footer>
          </div>
        </div>
        <div className="live-message" role="status" aria-live="polite">
          {message}
        </div>

      </div>
    </main>
  );
}
