import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateResolvedPortfolio,
  analyzePortfolio,
  buildSchemeIndex,
  exportPortfolioAnalysisCsv,
  matchScheme,
  parseBulkPortfolio,
  parseIndianCurrency,
  resolvePortfolioRows,
  type SchemeRecord,
} from "../lib/lookthrough.ts";

const schemes: SchemeRecord[] = [
  {
    id: "small",
    name: "Example Small Cap Fund",
    aliases: ["Example Smallcap"],
    amc: "Example AMC",
    category: "Small Cap",
    scope: "domestic",
    marketCap: { large: 4, mid: 8, small: 82, other: 6 },
    asOf: "2026-07-31",
    sourceUrl: "https://example.test/holdings.xlsx",
  },
  {
    id: "flexi",
    name: "Example Flexi Cap Fund",
    aliases: ["Example Flexicap"],
    scope: "domestic",
    marketCap: { large: 70, mid: 15, small: 10, other: 5 },
  },
  {
    id: "global",
    name: "Example Global Equity FoF",
    scope: "international",
  },
];

test("parses Indian currency notation and rejects non-currency text", () => {
  assert.equal(parseIndianCurrency("₹1,23,456.78"), 123456.78);
  assert.equal(parseIndianCurrency("Rs. 2.5 lakh"), 250000);
  assert.equal(parseIndianCurrency("1.25 cr"), 12500000);
  assert.equal(parseIndianCurrency("(₹12,500)"), -12500);
  assert.equal(parseIndianCurrency("12%"), null);
  assert.equal(parseIndianCurrency("—"), null);
});

test("prefers Current Value in a tabular paste with multiple value columns", () => {
  const parsed = parseBulkPortfolio(
    "Security Name\tCategory\tInvested Value\tCurrent Value\nExample Small Cap Fund\tSmall Cap\t₹1,00,000\t₹1,12,500",
  );
  assert.equal(parsed.delimiter, "tab");
  assert.equal(parsed.hasHeader, true);
  assert.deepEqual(parsed.rows.map(({ name, value }) => ({ name, value })), [
    { name: "Example Small Cap Fund", value: 112500 },
  ]);
});

test("parses quoted CSV and name-only newline input", () => {
  const csv = parseBulkPortfolio('Fund,Amount\n"Fund, Special",₹50,000');
  assert.equal(csv.rows[0].name, "Fund, Special");
  assert.equal(csv.rows[0].value, 50000);

  const names = parseBulkPortfolio("Example Small Cap Fund\nExample Flexi Cap Fund");
  assert.equal(names.delimiter, "line");
  assert.equal(names.rows.length, 2);
  assert.equal(names.rows[0].value, undefined);
});

test("matches only canonical names or declared aliases and surfaces ambiguity", () => {
  const duplicateAlias: SchemeRecord = {
    id: "other-small",
    name: "Other Small Cap Fund",
    aliases: ["Example Smallcap"],
    scope: "domestic",
    marketCap: { small: 100 },
  };
  const index = buildSchemeIndex([...schemes, duplicateAlias]);

  assert.equal(matchScheme("EXAMPLE FLEXI-CAP FUND", index).status, "matched");
  const ambiguous = matchScheme("Example Smallcap", index);
  assert.equal(ambiguous.status, "ambiguous");
  assert.equal(ambiguous.candidates.length, 2);
  assert.equal(matchScheme("Example Smol Cap", index).status, "unmatched");
});

test("separates international value and computes domestic look-through", () => {
  const parsed = parseBulkPortfolio(
    "Fund,Current Value\nExample Small Cap Fund,100\nExample Flexicap,300\nExample Global Equity FoF,200\nUnknown Fund,100",
  );
  const resolved = resolvePortfolioRows(parsed.rows, schemes);
  const result = aggregateResolvedPortfolio(resolved);

  assert.equal(result.totalInputValue, 700);
  assert.equal(result.resolvedValue, 600);
  assert.equal(result.unresolvedValue, 100);
  assert.equal(result.domesticValue, 400);
  assert.equal(result.internationalValue, 200);
  assert.equal(result.domesticExposureValue.large, 214);
  assert.equal(result.domesticExposureValue.mid, 53);
  assert.equal(result.domesticExposureValue.small, 112);
  assert.equal(result.domesticExposureValue.other, 21);
  assert.ok(Math.abs(result.domesticExposurePct.small - 28) < 1e-10);
  assert.equal(result.coverage.resolvedValuePct, 600 / 7);
  assert.equal(result.coverage.domesticDataPct, 100);
});

test("supports equal-weight name checking without storing or fetching anything", () => {
  const result = analyzePortfolio("Example Small Cap Fund\nExample Flexi Cap Fund", schemes, { defaultValue: 1 });
  assert.equal(result.totalInputValue, 2);
  assert.equal(result.domesticExposurePct.small, 46);
});

test("CSV export quotes commas and excludes international value from cap contributions", () => {
  const result = analyzePortfolio(
    'Fund,Amount\n"Example Small Cap Fund",100\nExample Global Equity FoF,200',
    schemes,
  );
  const csv = exportPortfolioAnalysisCsv(result);
  assert.match(csv, /Example Small Cap Fund,Example AMC/);
  assert.match(csv, /Example Global Equity FoF,,,international,200,0,0,0,0/);
  assert.match(csv, /https:\/\/example\.test\/holdings\.xlsx/);
});
