import { ClipboardList, Copy, Download, Info, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  fetchPublicJson,
  hasCaps,
  validateCatalogue,
  validateManifest,
  type DataManifest,
  type Fund,
  type Selection,
} from "../lib/fundData";
import { mergeSelections, validValue } from "../lib/fundSearch";
import { createStockLoader } from "../lib/stockLoader";
import type { FundStockRecord } from "../lib/stockLookthrough";
import OverlapAnswer from "./Answer";
import DownloadPanel from "./DownloadPanel";
import ExchangePanel from "./ExchangePanel";
import { amountOf, longDate, plural } from "./format";
import FundList, { FundSummary } from "./FundList";
import FundSearch from "./FundSearch";
import InfoPanel from "./InfoPanel";
import Logo from "./Logo";
import Mix from "./Mix";
import Nugget from "./Nugget";
import PastePanel from "./PastePanel";
import StockList, { type StockView } from "./StockList";
import Tabs, { type Tab } from "./Tabs";
import { useOverlap } from "./useOverlap";

type Panel = "paste" | "copy" | "download" | "info" | null;
type StockState = {
  key: string;
  status: "loading" | "ready" | "error";
  funds: FundStockRecord[];
};
type Catalogue = { funds: Fund[]; manifest: DataManifest };

const NO_FUNDS: Fund[] = [];
const NO_STOCKS: FundStockRecord[] = [];
const SUGGESTED = [
  "HDFC Mid Cap Fund",
  "ICICI Prudential Large Cap Fund",
  "Parag Parikh Flexi Cap Fund",
];
const loadStocks = createStockLoader();

async function loadCatalogue(signal: AbortSignal): Promise<Catalogue> {
  const manifest = validateManifest(
    await fetchPublicJson("/data/runtime-manifest.json", signal),
  );
  const { funds } = validateCatalogue(
    await fetchPublicJson(manifest.catalogueUrl, signal),
    manifest.asOf,
  );
  if (
    funds.length !== manifest.stockFundCount ||
    funds.some((fund) => !hasCaps(fund) || !fund.source)
  )
    throw new Error("Incomplete disclosure catalogue");
  return { funds, manifest };
}

export default function Home() {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [stock, setStock] = useState<StockState>({
    key: "",
    status: "loading",
    funds: [],
  });
  const [stockRetry, setStockRetry] = useState(0);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [cleared, setCleared] = useState<Selection[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [pairKey, setPairKey] = useState("");
  const [chosenView, setChosenView] = useState<StockView>("all");
  const [tab, setTab] = useState<Tab>("split");
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const panelArea = useRef<HTMLDivElement>(null);
  const lastFigure = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(() => controller.abort(), 15_000);
    loadCatalogue(controller.signal)
      .then((data) => {
        if (!cancelled) setCatalogue(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [retry]);

  const manifest = catalogue?.manifest;
  const funds = catalogue?.funds ?? NO_FUNDS;
  const idsKey = JSON.stringify(selections.map((row) => row.fund.id).sort());
  useEffect(() => {
    const ids = JSON.parse(idsKey) as string[];
    if (!manifest || !ids.length) return;
    let cancelled = false;
    setStock({ key: idsKey, status: "loading", funds: [] });
    loadStocks(manifest, ids)
      .then((records) => {
        if (!cancelled)
          setStock({ key: idsKey, status: "ready", funds: records });
      })
      .catch(() => {
        if (!cancelled) setStock({ key: idsKey, status: "error", funds: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [manifest, idsKey, stockRetry]);

  const { pairs, pending } = useOverlap(stock.funds);
  const stocksReady = stock.key === idsKey && stock.status === "ready";
  const stocksFailed = stock.key === idsKey && stock.status === "error";
  const pair =
    pairs.find((p) => `${p.firstId}|${p.secondId}` === pairKey) ??
    pairs[0] ??
    null;
  const total = selections.reduce((sum, row) => sum + amountOf(row), 0);
  const weighted =
    total > 0 && selections.every((row) => validValue(row.value) !== null);
  const viewExists =
    chosenView === "all" ||
    chosenView === "shared" ||
    selections.some((row) => row.fund.id === chosenView);
  const view: StockView = viewExists ? chosenView : "all";
  const suggested = useMemo(
    () =>
      SUGGESTED.flatMap((name) => funds.find((fund) => fund.name === name) ?? []),
    [funds],
  );

  const replace = (rows: Selection[], note: string): void => {
    setSelections(rows);
    setCleared([]);
    setMessage(note);
  };
  const clear = (): void => {
    setCleared(selections);
    setSelections([]);
    setChosenView("all");
    setTab("split");
    setEditing(false);
    setPanel(null);
    setMessage("Funds cleared");
  };
  const add = (fund: Fund): void =>
    replace(
      mergeSelections(selections, [{ fund, value: "" }]),
      `${fund.name} added`,
    );
  const openPanel = (next: Panel): void => {
    setPanel(panel === next ? null : next);
    if (panel !== next)
      requestAnimationFrame(() =>
        panelArea.current?.scrollIntoView({ block: "nearest" }),
      );
  };
  const showStocks = (next: StockView): void => {
    setChosenView(next);
    setTab("stocks");
    requestAnimationFrame(() => {
      const title = document.getElementById("stocks-title");
      title?.focus({ preventScroll: true });
      title?.scrollIntoView({ block: "nearest" });
    });
  };
  const empty = selections.length === 0;

  return (
    <main>
      <header className="top">
        <Logo
          onHome={empty ? undefined : clear}
          overlap={
            selections.length < 2 || stocksFailed
              ? null
              : stocksReady && !pending
                ? (pair?.overlapPct ?? null)
                : undefined
          }
        />
        <div className="tools">
          <button
            className="icon"
            aria-label="Paste a list"
            title="Paste a list"
            aria-expanded={panel === "paste"}
            disabled={!catalogue}
            onClick={() => openPanel("paste")}
          >
            <ClipboardList size={20} strokeWidth={1.75} />
          </button>
          {!empty && (
            <button
              className="icon"
              aria-label="Copy for AI"
              title="Copy for AI"
              aria-expanded={panel === "copy"}
              onClick={() => openPanel("copy")}
            >
              <Copy size={20} strokeWidth={1.75} />
              <span className="wide-only">Copy for AI</span>
            </button>
          )}
          {!empty && (
            <button
              className="icon"
              aria-label="Download"
              title="Download"
              aria-expanded={panel === "download"}
              onClick={() => openPanel("download")}
            >
              <Download size={20} strokeWidth={1.75} />
              <span className="wide-only">Download</span>
            </button>
          )}
          <button
            className="icon"
            aria-label="How it works"
            title="How it works"
            aria-expanded={panel === "info"}
            disabled={!catalogue}
            onClick={() => openPanel("info")}
          >
            <Info size={20} strokeWidth={1.75} />
          </button>
        </div>
      </header>

      <h1 className={empty ? "" : "sr-only"}>What do your funds really own?</h1>
      <div className="picker">
        {!empty && (
          <FundSummary
            rows={selections}
            total={total}
            open={editing}
            onToggle={() => setEditing(!editing)}
          />
        )}
        <FundSearch funds={funds} selected={selections} onAdd={add} />
      </div>
      {!empty && editing && (
        <FundList
          rows={selections}
          onValue={(id, value) =>
            setSelections((rows) =>
              rows.map((row) => (row.fund.id === id ? { ...row, value } : row)),
            )
          }
          onRemove={(id) =>
            selections.length === 1
              ? clear()
              : setSelections((rows) => rows.filter((row) => row.fund.id !== id))
          }
          onClear={clear}
        />
      )}

      <div ref={panelArea} className="panel-area">
        {panel === "paste" && (
          <PastePanel
            funds={funds}
            selections={selections}
            onClose={() => setPanel(null)}
            onImport={(rows, added) =>
              replace(rows, `${plural(added, "fund")} added`)
            }
          />
        )}
        {panel === "copy" && !empty && (
          <ExchangePanel
            rows={selections}
            stocks={stock.funds}
            stocksAvailable={stocksReady}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === "download" && !empty && manifest && (
          <DownloadPanel
            rows={selections}
            stocks={stock.funds}
            pairs={pairs}
            weighted={weighted}
            asOf={manifest.asOf}
            ready={stocksReady && !pending}
            failed={stocksFailed}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === "info" && manifest && (
          <InfoPanel
            funds={funds}
            manifest={manifest}
            onClose={() => setPanel(null)}
          />
        )}
      </div>

      {failed && (
        <div role="alert" className="panel">
          <p>The fund list could not load. Check your connection and try again.</p>
          <button
            className="pill"
            onClick={() => {
              setFailed(false);
              setRetry((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      )}

      {empty && suggested.length > 0 && (
        <div className="suggestions">
          {suggested.map((fund) => (
            <button
              key={fund.id}
              className="pill"
              aria-label={`Add ${fund.name}`}
              onClick={() => add(fund)}
            >
              <Plus size={16} strokeWidth={1.75} />
              {fund.name.replace(/ Fund$/, "")}
            </button>
          ))}
        </div>
      )}
      {empty && cleared.length > 0 && (
        <div className="row-between">
          <small>{plural(cleared.length, "fund")} cleared.</small>
          <button
            className="link"
            onClick={() => replace(cleared, "Your funds are back")}
          >
            Undo
          </button>
        </div>
      )}

      {!empty && (
        <Tabs current={tab} onChange={setTab}>
          {tab === "split" && (
            <Mix
              rows={selections}
              stocks={stocksReady ? stock.funds : NO_STOCKS}
              weighted={weighted}
              onHoldings={showStocks}
            >
              {stocksReady && !pending && (
                <Nugget
                  rows={selections}
                  stocks={stock.funds}
                  pairs={pairs}
                  weighted={weighted}
                />
              )}
            </Mix>
          )}
          {tab !== "split" && stocksFailed && (
            <div role="alert" className="panel">
              <p>The stock holdings could not load.</p>
              <button className="pill" onClick={() => setStockRetry((n) => n + 1)}>
                Try again
              </button>
            </div>
          )}
          {tab !== "split" && !stocksFailed && (!stocksReady || pending) && (
            <p role="status">Loading holdings…</p>
          )}
          {tab === "overlap" && selections.length === 1 && (
            <p>Add another fund to see what they share.</p>
          )}
          {tab === "overlap" && stocksReady && !pending && pair && (
            <OverlapAnswer
              pairs={pairs}
              current={pair}
              onPick={(next) => setPairKey(`${next.firstId}|${next.secondId}`)}
              onStocks={() => showStocks("shared")}
              lastFigure={lastFigure}
            />
          )}
          {tab === "stocks" && stocksReady && !pending && (
            <StockList
              key={`${view}|${view === "shared" ? `${pair?.firstId}|${pair?.secondId}` : ""}`}
              rows={selections}
              stocks={stock.funds}
              pair={pair}
              view={view}
              allWeighted={weighted}
              onView={setChosenView}
            />
          )}
        </Tabs>
      )}

      <footer>
        <span>
          Nothing you enter is stored. This is only for analysis, not a
          recommendation.
        </span>
        {manifest ? (
          <span>Holdings as of {longDate(manifest.asOf)}</span>
        ) : (
          <span>{failed ? "Fund list unavailable" : "Loading funds…"}</span>
        )}
        {manifest && (
          <button
            className="link"
            aria-expanded={panel === "info"}
            onClick={() => openPanel("info")}
          >
            {funds.length} funds covered
          </button>
        )}
      </footer>
      <div className="sr-only" role="status" aria-live="polite">
        {message}
      </div>
    </main>
  );
}
