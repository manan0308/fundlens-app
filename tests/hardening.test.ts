import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import {
  parseBulkPortfolio,
  remainingBulkInput,
  parseIndianCurrency,
} from "../lib/lookthrough.ts";
import { matchFund, mergeSelections, validValue } from "../lib/fundSearch.ts";
import { createStockLoader } from "../lib/stockLoader.ts";
import {
  validateCatalogue,
  validateManifest,
  hasCaps,
  type Selection,
} from "../lib/fundData.ts";
import {
  aggregateStockLookthrough,
  validateStocks,
  pairwiseStockOverlap,
} from "../lib/stockLookthrough.ts";
import {
  exportAiSummary,
  exportSelection,
  exportStockTable,
  AI_IMPORT_PROMPT,
} from "../lib/aiExchange.ts";
const candidate = process.env.npm_lifecycle_event === "test:same-day";
const root = new URL(candidate ? "../.snapshot/candidate/" : "../.snapshot/full/", import.meta.url);
const read = (url: string) => JSON.parse(fs.readFileSync(new URL("." + url, root), "utf8"));
const manifest = validateManifest(read("/data/runtime-manifest.json"));
const rawCatalogue = read(manifest.catalogueUrl);
const rawStocks = read(manifest.stocksUrl);
const snapshot = manifest.asOf;
const catalogue = validateCatalogue(rawCatalogue, snapshot);
const stockData = validateStocks(rawStocks, snapshot);
const selected: Selection[] = [
  "Parag Parikh Flexi Cap Fund",
  "Nippon India Small Cap Fund",
  "ICICI Prudential Large Cap Fund",
].map((name, i) => ({
  fund: matchFund(catalogue.funds, name)!,
  value: ["500000", "200000", "300000"][i],
}));

test("AI markdown table retains current-value precedence, links and missing values", () => {
  const input =
    "```markdown\n| **Fund name** | Invested value | Current value |\n| --- | ---: | ---: |\n| [HDFC Flexi Cap Fund](https://example.com) | 1 lakh | 2 lakh |\n| Nippon India Small Cap Fund | 1000 | |\n```";
  const parsed = parseBulkPortfolio(input);
  assert.equal(parsed.issues.length, 0);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].value, 200000);
  assert.equal(parsed.rows[1].value, undefined);
  const remaining = parseBulkPortfolio(remainingBulkInput(input, [2]));
  assert.equal(remaining.rows.length, 1);
  assert.equal(remaining.rows[0].value, undefined);
});
test("AI bullet lists and fenced TSV round trip", () => {
  assert.deepEqual(
    parseBulkPortfolio(
      "1. **HDFC Flexi Cap Fund**\n- Nippon India Small Cap Fund",
    ).rows.map((r) => r.name),
    ["HDFC Flexi Cap Fund", "Nippon India Small Cap Fund"],
  );
  const rows = parseBulkPortfolio(
    "```tsv\n" + exportSelection(selected, true) + "\n```",
  ).rows;
  assert.deepEqual(
    rows.map((r) => r.value),
    [500000, 200000, 300000],
  );
  assert.ok(rows.every((r) => matchFund(catalogue.funds, r.name)));
});
test("headerless CSV preserves Indian commas without accepting malformed grouping", () => {
  assert.equal(
    parseBulkPortfolio("HDFC Flexi Cap Fund,₹1,25,000").rows[0].value,
    125000,
  );
  for (const amount of [
    "1,2",
    "1 2",
    "12,34",
    "1,234,56",
    "NaN",
    "Infinity",
    "1e999",
  ])
    assert.equal(parseIndianCurrency(amount), null, amount);
  assert.equal(parseIndianCurrency("1,234,567.89"), 1234567.89);
  assert.equal(parseIndianCurrency("12,34,567.89"), 1234567.89);
});
test("invested cost is never silently treated as current market value", () => {
  const parsed = parseBulkPortfolio(
    "Fund name\tInvested value\nHDFC Flexi Cap Fund\t1000",
  );
  assert.equal(parsed.rows.length, 0);
  assert.match(parsed.issues[0].message, /invested cost/);
  assert.equal(
    parseBulkPortfolio(
      "Fund name\tCurrent value (INR)\nHDFC Flexi Cap Fund\t1000",
    ).rows[0].value,
    1000,
  );
});
test("unclosed quotes and oversized pastes fail closed", () => {
  assert.equal(
    parseBulkPortfolio('Fund name,Current value\n"HDFC,12').rows.length,
    0,
  );
  assert.equal(parseBulkPortfolio("a".repeat(250001)).issues.length, 1);
  assert.equal(parseBulkPortfolio("HDFC\n".repeat(2001)).rows.length, 0);
});
test("invalid existing values and extreme amounts are not silently replaced", () => {
  assert.equal(validValue("999999999999999999"), null);
  const existing = [{ fund: selected[0].fund, value: "bad" }];
  assert.equal(mergeSelections(existing, [selected[0]])[0].value, "bad");
  assert.throws(
    () =>
      mergeSelections(
        [{ fund: selected[0].fund, value: "9000000000000" }],
        [{ fund: selected[0].fund, value: "9000000000000" }],
      ),
    /too large/,
  );
});
test("November disclosures reproduce the comparison in the README", () => {
  const ids = ["HDFC Mid Cap Fund", "ICICI Prudential Large Cap Fund"].map(
    name => matchFund(catalogue.funds, name)!.id,
  );
  const [result] = pairwiseStockOverlap(ids, stockData.funds);
  assert.equal(result.commonStocks, 9);
  assert.equal(result.overlapPct.toFixed(2), "4.60");
});

test("public source snapshots reconcile and have unique IDs", () => {
  assert.equal(snapshot, "2026-11-30");
  assert.equal(catalogue.funds.length, 534);
  assert.equal(new Set(catalogue.funds.map(f => f.amc)).size, 42);
  assert.equal(stockData.funds.length, catalogue.funds.length);
  assert.equal(stockData.funds.reduce((total, f) => total + f.holdingCount, 0), 32335);
  assert.ok(catalogue.funds.every(f => hasCaps(f) && f.asOf === snapshot && f.source));
  assert.ok(stockData.funds.every(f => f.asOf === snapshot && f.holdings.length &&
    f.holdings.every(h => h.name.trim()) &&
    new Set(f.holdings.map(h => h.isin)).size === f.holdingCount));
  assert.equal(stockData.funds.length, rawStocks.coverage.fundsWithStockRows);
  assert.throws(
    () =>
      validateCatalogue({ funds: [catalogue.funds[0], catalogue.funds[0]] }),
    /identity/,
  );
  assert.throws(
    () => validateCatalogue({ funds: [{ ...catalogue.funds[0], large: NaN }] }),
    /allocation/,
  );
  assert.throws(
    () =>
      validateCatalogue({
        funds: [
          { ...catalogue.funds[0], source: { url: "javascript:alert(1)" } },
        ],
      }),
    /URL/,
  );
  assert.throws(
    () =>
      validateStocks({ asOf: "2026-06-30", funds: stockData.funds }, snapshot),
    /snapshot/,
  );
  assert.throws(
    () =>
      validateStocks(
        {
          asOf: snapshot,
          funds: [{ ...stockData.funds[0], weightCovered: 0 }],
        },
        snapshot,
      ),
    /reconciliation/,
  );
});
test("runtime manifest rejects foreign endpoints and traversal", () => {
  for (const catalogueUrl of [
    "https://evil.test/collect",
    "/data/../private.json",
    "/data/runtime/nope.json",
  ])
    assert.throws(() =>
      validateManifest({
        catalogueUrl,
        stocksUrl: "/data/runtime/stocks-0123456789abcdef.json",
        stockFundCount: 1, asOf: snapshot,
      }),
    );
});
test("duplicate portfolio rows preserve value but do not inflate coverage counts", () => {
  const p = selected[0],
    r = aggregateStockLookthrough(
      [
        { fundId: p.fund.id, value: 100 },
        { fundId: p.fund.id, value: 200 },
      ],
      stockData.funds,
    );
  assert.equal(r.totalValue, 300);
  assert.equal(r.coveredFundCount, 1);
  assert.equal(r.valuedFundCount, 1);
});
test("AI summary excludes amounts by default and preserves limitations", () => {
  const text = exportAiSummary(selected, stockData.funds, false, true);
  assert.doesNotMatch(text, /500000|300000|200000|Portfolio denominator/);
  assert.match(text, /Investment values deliberately omitted/);
  assert.match(text, /Unknown coverage is not zero/);
  assert.ok(text.includes(snapshot));
  assert.match(text, /https:\/\//);
  assert.match(
    exportAiSummary(selected, [], false, false),
    /No stock or overlap conclusions/,
  );
  assert.match(AI_IMPORT_PROMPT, /Do not substitute invested cost/);
});
test("weighted summary matches actual HDFC Bank exposure and exports all stocks", () => {
  const text = exportAiSummary(selected, stockData.funds, true, true);
  assert.match(text, /Portfolio denominator: INR 1000000.00/);
  const expectedBankPct = selected.reduce((sum, selection) => {
    const disclosure = stockData.funds.find((f) => f.id === selection.fund.id)!;
    const bankWeight = disclosure.holdings
      .filter((h) => h.isin === "INE040A01034")
      .reduce((w, h) => w + h.weight, 0);
    return sum + (Number(selection.value) / 1000000) * bankWeight;
  }, 0);
  assert.ok(text.includes(`HDFC Bank Ltd. | ${expectedBankPct.toFixed(4)}%`));
  const table = exportStockTable(selected, stockData.funds, true);
  const aggregate = aggregateStockLookthrough(
    selected.map((r) => ({ fundId: r.fund.id, value: Number(r.value) })),
    stockData.funds,
  );
  assert.equal(table.split("\n").length, aggregate.stocks.length + 1);
  const bankLine = table
    .split("\n")
    .find((line) => line.startsWith("INE040A01034\t"))!;
  assert.ok(bankLine.includes(expectedBankPct.toFixed(6)));
  assert.ok(
    Math.abs(
      aggregate.stocks.find((s) => s.isin === "INE040A01034")!.portfolioPct -
        expectedBankPct,
    ) < 0.000001,
  );
});
test("incomplete and missing data never becomes a complete weighted AI report", () => {
  const rows = [{ ...selected[0], value: "" }, selected[1]];
  const text = exportAiSummary(rows, stockData.funds, true, true);
  assert.match(text, /No weighted portfolio conclusion/);
  assert.doesNotMatch(text, /Portfolio denominator/);
  // Missing-coverage behavior must remain testable when real coverage is 100%.
  const pending = { ...catalogue.funds[0], id: "synthetic-pending", name: "Uncovered fixture", status: "pending", source: null,
    asOf: null, large: null, mid: null, small: null, other: null, international: null };
  assert.match(
    exportAiSummary(
      [{ fund: pending, value: "100" }],
      stockData.funds,
      true,
      true,
    ),
    /Uncovered: 100.0000%/,
  );
});
test("stock allocations stay identical across name-only and weighted modes", () => {
  const a = aggregateStockLookthrough(
    selected.map((r) => ({ fundId: r.fund.id, value: 1 })),
    stockData.funds,
  );
  const b = aggregateStockLookthrough(
    selected.map((r) => ({ fundId: r.fund.id, value: Number(r.value) })),
    stockData.funds,
  );
  assert.deepEqual(
    a.stocks.find((s) => s.isin === "INE040A01034")!.fundWeights,
    b.stocks.find((s) => s.isin === "INE040A01034")!.fundWeights,
  );
  const pair = pairwiseStockOverlap(
    selected.map((r) => r.fund.id),
    stockData.funds,
  )[0];
  const first = stockData.funds.find((f) => f.id === pair.firstId)!;
  const second = stockData.funds.find((f) => f.id === pair.secondId)!;
  const isins = [...new Set(first.holdings.map((h) => h.isin))];
  const expected = isins.reduce(
    (sum, isin) =>
      sum +
      Math.min(
        first.holdings
          .filter((h) => h.isin === isin)
          .reduce((sum, h) => sum + h.weight, 0),
        second.holdings
          .filter((h) => h.isin === isin)
          .reduce((sum, h) => sum + h.weight, 0),
      ),
    0,
  );
  assert.ok(Math.abs(pair.overlapPct - expected) < 0.000001);
});

test("AI exports retain both sources for the reviewed FoF look-through", () => {
  const fund=matchFund(catalogue.funds,"Mirae Asset BSE India Defence ETF FoF")!;
  const text=exportAiSummary([{fund,value:"100000"}],stockData.funds,true,true);
  assert.match(text,/Underlying ETF look-through/);
  assert.match(text,/defenfof_nov2026\.xlsx/);
  assert.match(text,/defence_nov2026\.xlsx/);
  assert.match(text,/not renormalised/);
});

test("unrelated portfolios request the same stock bundle exactly once", async () => {
  const ids = selected.map(r => r.fund.id);
  const calls: string[] = [];
  const load = createStockLoader(async url => {
    calls.push(url);
    return read(url);
  });
  const [a, b] = await Promise.all([load(manifest, ids.slice(0,2)), load(manifest, [ids[2], ids[2]])]);
  assert.equal(a.length, 2);
  assert.equal(b.length, 1);
  assert.equal(b[0].id, ids[2]);
  assert.deepEqual(await load(manifest, []), []);
  await load(manifest, ids);
  assert.deepEqual(calls, [manifest.stocksUrl]);
});

test("failed and incomplete stock downloads can retry without revealing fund choices", async () => {
  const id = selected[0].fund.id;
  let calls = 0;
  const load = createStockLoader(async url => {
    if (++calls === 1) throw new Error("offline");
    if (calls === 2) return {asOf: snapshot, funds: [stockData.funds[0]]};
    return read(url);
  });
  await assert.rejects(load(manifest, [id]), /offline/);
  await assert.rejects(load(manifest, [id]), /Incomplete/);
  assert.equal((await load(manifest, [id])).length, 1);
  assert.throws(() => validateManifest({...manifest, stockFiles: {[id]: "/data/runtime/stock-0123456789abcdef.json"}}));
});

test("a bundle with the right count but a missing selected fund can retry", async () => {
  const id = selected[0].fund.id;
  let calls = 0;
  const load = createStockLoader(async (url) => {
    const bundle = read(url);
    if (++calls === 1) bundle.funds.find((f: { id: string }) => f.id === id).id += "-stale";
    return bundle;
  });
  await assert.rejects(load(manifest, [id]), /Incomplete/);
  assert.equal((await load(manifest, [id]))[0].id, id);
  assert.equal(calls, 2);
});

test("large imports use one bulk request and preserve only selected funds", async () => {
  const ids = stockData.funds.slice(0,31).map(f=>f.id);
  const calls: string[] = [];
  const load = createStockLoader(async url => {
    calls.push(url);
    return read(url);
  });
  const records = await load(manifest, ids);
  assert.deepEqual(calls,[manifest.stocksUrl]);
  assert.equal(records.length,31);
  assert.ok(records.every(f=>ids.includes(f.id)));
});

test("monthly disclosure manifests must cite same-day market caps or a prior half-year list", () => {
  for (const classificationAsOf of ["2026-12-31", "2026-03-31", "2026-10-31"]) {
    assert.throws(() => validateManifest({ ...manifest, classificationAsOf }), /manifest/);
  }
  assert.throws(() => validateManifest({ ...manifest, classificationUrl: "file:///private" }), /manifest/);
  assert.equal(validateManifest({ ...manifest, asOf: "2026-11-30", classificationAsOf: "2026-11-30" }).classificationAsOf, "2026-11-30");
  const newer = validateManifest({
    ...manifest, asOf: "2027-01-31", classificationAsOf: "2026-12-31",
  });
  assert.equal(newer.classificationAsOf, "2026-12-31");
});

test("the public and local editions reproduce their own dated HDFC market-cap weights", () => {
  const hdfc = matchFund(catalogue.funds, "HDFC Mid Cap Fund")!;
  const split = [hdfc.large, hdfc.mid, hdfc.small, hdfc.other].map(v => v!.toFixed(1));
  assert.equal(manifest.classificationAsOf, candidate ? manifest.asOf : "2026-06-30");
  assert.deepEqual(split, candidate
    ? ["13.6", "64.4", "16.0", "6.0"]
    : ["11.0", "66.8", "16.2", "6.0"]);
  assert.equal(new URL(manifest.classificationUrl!).hostname,
    candidate ? "www.stockscans.in" : "www.amfiindia.com");
});
