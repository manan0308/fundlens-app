import type { Selection } from "./fundData.ts";
import { validValue } from "./fundSearch.ts";
import { aggregateStockLookthrough, type FundStockRecord } from "./stockLookthrough.ts";

const BYTE_ORDER_MARK = "\uFEFF"; // Lets Excel read the file as UTF-8.

function cell(value: string): string {
  const flat = value.replace(/[\t\r\n]+/g, " ").trim();
  const safe = /^[=+@-]/.test(flat) ? `'${flat}` : flat;
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Every stock in the selected funds, one row each, with one weight column per fund. */
export function stockCsv(
  rows: readonly Selection[],
  stocks: readonly FundStockRecord[],
  includeAmounts: boolean,
  asOf: string,
): string {
  const amounts = rows.map((row) => validValue(row.value));
  const total = amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0);
  const weighted = includeAmounts && total > 0 && !amounts.includes(null);
  const list = aggregateStockLookthrough(
    rows.map((row) => ({ fundId: row.fund.id, value: 1 })),
    stocks,
  ).stocks.map((stock) => ({
    ...stock,
    money: rows.reduce(
      (sum, row, i) => sum + ((amounts[i] ?? 0) * (stock.fundWeights[row.fund.id] ?? 0)) / 100,
      0,
    ),
  }));
  if (weighted) list.sort((a, b) => b.money - a.money);
  const header = [
    "Company",
    "ISIN",
    "Funds holding it",
    ...(weighted ? ["Your money in it (INR)", "Share of your money %"] : []),
    ...rows.map((row) => `${row.fund.name} %`),
  ];
  const body = list.map((stock) => [
    stock.name,
    stock.isin,
    String(stock.fundCount),
    ...(weighted
      ? [stock.money.toFixed(2), ((stock.money / total) * 100).toFixed(4)]
      : []),
    ...rows.map((row) => stock.fundWeights[row.fund.id]?.toFixed(4) ?? ""),
  ]);
  const notes = [
    [],
    [`Holdings as of ${asOf}. Listed Indian shares only.`],
    ["This is only for analysis, not a recommendation."],
  ];
  return (
    BYTE_ORDER_MARK +
    [header, ...body, ...notes].map((line) => line.map(cell).join(",")).join("\r\n")
  );
}
