import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateStockLookthrough,
  pairwiseStockOverlap,
  validateStocks,
  type FundStockRecord,
} from "../lib/stockLookthrough.ts";

const funds: FundStockRecord[] = [
  {
    id: "fund-a",
    name: "Fund A",
    asOf: "2026-07-31",
    status: "verified-listed-equity",
    weightCovered: 90,
    holdingCount: 2,
    holdings: [
      { isin: "INE040A01034", name: "HDFC Bank Limited", weight: 10 },
      { isin: "INE002A01018", name: "Reliance Industries Limited", weight: 5 },
    ],
  },
  {
    id: "fund-b",
    name: "Fund B",
    asOf: "2026-07-31",
    status: "verified-listed-equity",
    weightCovered: 80,
    holdingCount: 1,
    holdings: [{ isin: "INE040A01034", name: "HDFC Bank Ltd.", weight: 6 }],
  },
];

test("exposure above NAV requires explicit reconciled net payables", () => {
  const record = {
    ...funds[0],
    weightCovered: 100.2,
    holdings: [
      { ...funds[0].holdings[0], weight: 60 },
      { ...funds[0].holdings[1], weight: 40.2 },
    ],
    audit: {
      netCurrentAssetsWeight: -0.5,
      navMarketValue: 1000,
      listedSectionTotal: 100.2,
    },
  };
  assert.doesNotThrow(() =>
    validateStocks({ asOf: record.asOf, funds: [record] }, record.asOf),
  );
  assert.throws(
    () =>
      validateStocks(
        { asOf: record.asOf, funds: [{ ...record, audit: undefined }] },
        record.asOf,
      ),
    /reconciliation/,
  );
  assert.throws(
    () =>
      validateStocks(
        {
          asOf: record.asOf,
          funds: [
            {
              ...record,
              audit: { ...record.audit, netCurrentAssetsWeight: 0 },
            },
          ],
        },
        record.asOf,
      ),
    /reconciliation/,
  );
});

test("weights common stocks by the full portfolio value", () => {
  const result = aggregateStockLookthrough(
    [
      { fundId: "fund-a", value: 600 },
      { fundId: "fund-b", value: 400 },
    ],
    funds,
  );
  assert.equal(result.sourceFundCoveragePct, 100);
  assert.equal(result.stocks[0].isin, "INE040A01034");
  assert.equal(result.stocks[0].portfolioPct, 8.4);
  assert.equal(result.stocks[0].fundCount, 2);
  assert.equal(result.stocks[1].portfolioPct, 3);
});

test("ETF look-through requires dated underlying provenance", () => {
  const record = {
    ...funds[1], weightCovered: 6,
    source: { title: "FoF", url: "https://example.com/fof.xlsx", underlyingSources: [
      { title: "ETF", url: "https://example.com/etf.xlsx", asOf: "2026-07-31" },
    ] },
    audit: { lookthroughDepth: 1, underlyingWeight: 99, underlyingIsin: "INF769K01QC2" },
  };
  const check = (fund: FundStockRecord) => validateStocks({asOf: record.asOf, funds: [fund]}, record.asOf);
  assert.doesNotThrow(() => check(record));
  assert.throws(() => check({...record, source: undefined}), /provenance/);
  assert.throws(() => check({...record, source: {...record.source, underlyingSources: [
    {...record.source.underlyingSources[0], asOf: "2026-06-30"},
  ]}}), /provenance/);
  assert.throws(() => check({...record, audit: {...record.audit, underlyingWeight: 0}}), /provenance/);
});

test("keeps missing stock-level funds in the denominator", () => {
  const result = aggregateStockLookthrough(
    [
      { fundId: "fund-a", value: 500 },
      { fundId: "fund-without-stock-rows", value: 500 },
    ],
    funds,
  );
  assert.equal(result.sourceFundCoveragePct, 50);
  assert.equal(result.stocks[0].portfolioPct, 5);
  assert.equal(result.coveredFundCount, 1);
  assert.equal(result.valuedFundCount, 2);
});

test("overlap sums minimum NAV weights, not percent of matching names", () => {
  const pair = pairwiseStockOverlap(["fund-a", "fund-b"], funds)[0];
  assert.equal(pair.overlapPct, 6);
  assert.equal(pair.commonStocks, 1);
  assert.equal(pairwiseStockOverlap(["fund-a", "unknown"], funds).length, 0);
});

test("overlap aggregates duplicate ISIN rows and preserves total-NAV basis", () => {
  const duplicate = {
    ...funds[0],
    id: "fund-c",
    holdings: [
      ...funds[0].holdings,
      { isin: "INE040A01034", name: "HDFC", weight: 2 },
    ],
  };
  const result = pairwiseStockOverlap(
    ["fund-a", "fund-c"],
    [...funds, duplicate],
  );
  assert.equal(result[0].overlapPct, 15);
  assert.equal(result[0].commonStocks, 2);
});
