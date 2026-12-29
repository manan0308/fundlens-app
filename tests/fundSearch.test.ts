import assert from "node:assert/strict";
import test from "node:test";
import { parseBulkPortfolio, remainingBulkInput } from "../lib/lookthrough.ts";
import { matchFund, mergeSelections, searchFunds, validValue } from "../lib/fundSearch.ts";
const funds = [
  { id: "a", name: "HDFC Flexi Cap Fund", amc: "HDFC Mutual Fund", category: "Flexi Cap", aliases: [], aumRank: 2 },
  { id: "b", name: "HDFC Mid Cap Fund", amc: "HDFC Mutual Fund", category: "Mid Cap", aliases: [], aumRank: 8 },
  { id: "c", name: "Parag Parikh Flexi Cap Fund", amc: "PPFAS Mutual Fund", category: "Flexi Cap", aliases: ["PPFAS Flexicap"], aumRank: 1 },
];
test("search handles cap spelling, plan suffixes and aliases", () => {
  assert.equal(searchFunds(funds, "hdfc flexicap direct growth")[0]?.id, "a");
  assert.equal(matchFund(funds, "PPFAS flexicap")?.id, "c");
  assert.equal(matchFund(funds, "HDFC"), undefined);
  assert.equal(searchFunds(funds, "no such fund").length, 0);
});
test("amounts reject malformed and negative values without stripping signs", () => {
  assert.equal(validValue("-5 lakh"), null);
  assert.equal(validValue("1.2.3"), null);
  assert.equal(validValue(""), null);
  assert.equal(validValue("0"), 0);
  assert.equal(validValue("₹1,25,000"), 125000);
  assert.equal(validValue("5 lakh"), 500000);
});
test("selection is deduplicated and repeated portfolio rows sum values", () => {
  const rows = mergeSelections([{ fund: funds[0], value: "2 lakh" }], [{ fund: funds[0], value: "3 lakh" }, { fund: funds[1], value: "" }, { fund: funds[1], value: "" }]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].value, "500000");
  assert.equal(rows[1].value, "");
  assert.equal(mergeSelections(rows, [{ fund: funds[0], value: "" }])[0].value, "500000");
});
test("partial import retains current-value headers and does not reinterpret invalid values", () => {
  const input = 'Security Name\tInvested Value\tCurrent Value\nHDFC Flexi Cap Fund\t1 lakh\t2 lakh\nUnknown Fund\t1 lakh\t4 lakh\nNippon India Small Cap Fund\t1 lakh\tbadvalue';
  const remaining = parseBulkPortfolio(remainingBulkInput(input, [2]));
  assert.equal(remaining.hasHeader, true);
  assert.equal(remaining.rows.length, 2);
  assert.equal(remaining.rows[0].value, 400000);
  assert.equal(remaining.rows[1].value, undefined);
  assert.equal(remaining.issues.length, 1);
});
