import assert from "node:assert/strict";
import { test } from "node:test";
import type { Selection } from "../lib/fundData.ts";
import { stockCsv } from "../lib/stockCsv.ts";
import type { FundStockRecord } from "../lib/stockLookthrough.ts";

const row = (id: string, name: string, value: string): Selection => ({
  fund: { id, name, amc: "A", category: "C" } as Selection["fund"],
  value,
});
const record = (id: string, holdings: [string, string, number][]): FundStockRecord => ({
  id,
  name: id,
  asOf: "2026-11-30",
  status: "verified-listed-equity",
  weightCovered: 100,
  holdingCount: holdings.length,
  holdings: holdings.map(([isin, name, weight]) => ({ isin, name, weight })),
});
const stocks = [
  record("a", [["INE1", "Alpha, Inc", 10], ["INE2", "=SUM(A1)", 5]]),
  record("b", [["INE1", "Alpha, Inc", 20]]),
];
const rows = (first: string, second: string): Selection[] => [
  row("a", "Fund A", first),
  row("b", "Fund B", second),
];
const lines = (text: string): string[] => text.replace("\uFEFF", "").split("\r\n");

test("rupees and shares use every fund's amount", () => {
  const [header, alpha] = lines(stockCsv(rows("1 lakh", "3 lakh"), stocks, true, "30 November 2026"));
  assert.equal(header, "Company,ISIN,Funds holding it,Your money in it (INR),Share of your money %,Fund A %,Fund B %");
  assert.equal(alpha, '"Alpha, Inc",INE1,2,70000.00,17.5000,10.0000,20.0000');
});

test("leaving amounts out drops everything worked out from them", () => {
  const text = stockCsv(rows("1 lakh", "3 lakh"), stocks, false, "30 November 2026");
  assert.equal(lines(text)[0], "Company,ISIN,Funds holding it,Fund A %,Fund B %");
  assert.ok(!text.includes("INR") && !text.includes("70000"));
});

test("a missing amount is never guessed", () => {
  assert.ok(!stockCsv(rows("1 lakh", ""), stocks, true, "x").includes("INR"));
});

test("names cannot run as spreadsheet formulas", () => {
  assert.ok(stockCsv(rows("", ""), stocks, true, "x").includes("\r\n'=SUM(A1),INE2,1,5.0000,\r\n"));
});

test("a fund worth zero still lists its stocks", () => {
  const text = stockCsv(rows("1 lakh", "0"), stocks, true, "x");
  assert.equal(lines(text)[1], '"Alpha, Inc",INE1,2,10000.00,10.0000,10.0000,20.0000');
});
