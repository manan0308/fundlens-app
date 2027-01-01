import type { Selection } from "../lib/fundData";
import { createPdf, PAGE, pdfSafe, type TextStyle } from "../lib/pdf";
import {
  aggregateStockLookthrough,
  type FundOverlap,
  type FundStockRecord,
} from "../lib/stockLookthrough";
import {
  amountOf, combinedSplit, money, pct, plural, shortName, insideOther, splitOf,
  splitSentence, visibleBuckets, type Split,
} from "./format";

const LEFT = 48;
const RIGHT = PAGE.width - 48;
const WIDTH = RIGHT - LEFT;
const BOTTOM = PAGE.height - 64;
const SOFT = [85, 85, 85] as const;
const LINE = [229, 229, 229] as const;
const TOP_PAIRS = 10;
const TOP_STOCKS = 10;

type Measure = (value: string, style?: TextStyle) => number;

function createMeasure(): Measure {
  const canvas = document.createElement("canvas").getContext("2d");
  if (!canvas) throw new Error("This browser cannot measure text");
  return (value, { size = 10, bold = false } = {}) => {
    canvas.font = `${bold ? "bold " : ""}${size}px Helvetica, Arial, sans-serif`;
    return canvas.measureText(pdfSafe(value)).width;
  };
}

export type ReportInput = {
  rows: Selection[];
  stocks: FundStockRecord[];
  pairs: FundOverlap[];
  weighted: boolean;
  includeAmounts: boolean;
  asOf: string;
};

export function summaryPdf({
  rows, stocks, pairs, weighted, includeAmounts, asOf,
}: ReportInput): Uint8Array<ArrayBuffer> {
  const pdf = createPdf("FundLens summary");
  const measure = createMeasure();
  const showMoney = weighted && includeAmounts;
  const total = rows.reduce((sum, row) => sum + amountOf(row), 0);
  let y = 58;

  const space = (height: number): void => {
    if (y + height <= BOTTOM) return;
    pdf.addPage();
    y = 58;
  };
  const right = (value: string, style?: TextStyle): void =>
    pdf.text(RIGHT - measure(value, style), y, value, style);
  const fit = (value: string, width: number, style?: TextStyle): string => {
    if (measure(value, style) <= width) return value;
    let end = value.length;
    while (end > 1 && measure(`${value.slice(0, end)}...`, style) > width) end--;
    return `${value.slice(0, end).trimEnd()}...`;
  };
  const paragraph = (value: string, style: TextStyle, leading: number): void => {
    let line = "";
    const flush = (): void => {
      space(leading);
      pdf.text(LEFT, y, line, style);
      y += leading;
    };
    for (const word of value.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next, style) > WIDTH) {
        flush();
        line = word;
      } else line = next;
    }
    flush();
  };
  const heading = (value: string): void => {
    space(70);
    y += 20;
    pdf.text(LEFT, y, value, { size: 13, bold: true });
    y += 10;
  };
  const rule = (): void => pdf.rect(LEFT, y, WIDTH, 0.75, LINE);
  const bar = (split: Split, height: number): void => {
    const visible = visibleBuckets(split);
    const sum = visible.reduce((n, { key }) => n + Math.max(0, split[key]), 0) || 1;
    let x = LEFT;
    for (const { key, rgb } of visible) {
      const width = (Math.max(0, split[key]) / sum) * WIDTH;
      pdf.rect(x, y, Math.max(0, width - 1.5), height, rgb);
      x += width;
    }
  };

  pdf.text(LEFT, y, "FundLens", { size: 13, bold: true });
  right(`Holdings as of ${asOf}`, { color: SOFT });
  y += 40;
  const split = combinedSplit(rows, weighted);
  paragraph(splitSentence(split, rows.length > 1), { size: 18, bold: true }, 23);
  const count = plural(rows.length, "fund");
  const basis = showMoney
    ? `${count}, ${money(total)} in total.`
    : weighted && rows.length > 1
      ? `${count}. Weighted by the amount in each fund.`
      : `${count}.`;
  paragraph(
    !weighted && rows.length > 1 ? `${basis} This assumes the same amount in each fund.` : basis,
    { size: 11, color: SOFT },
    16,
  );
  bar(split, 22);
  y += 38;
  let x = LEFT;
  for (const { key, label, rgb } of visibleBuckets(split)) {
    pdf.rect(x, y - 7.5, 8, 8, rgb);
    const value = `${label} ${pct(split[key])}`;
    pdf.text(x + 13, y, value);
    x += measure(value) + 30;
  }
  y += 8;
  const other = insideOther(rows, stocks, weighted);
  if (other.length && split.other >= 0.05) {
    y += 10;
    paragraph(`Inside Other: ${other.join("; ")}.`, { size: 8.5, color: SOFT }, 12);
  }

  if (rows.length > 1) {
    heading("Fund by fund");
    for (const row of rows) {
      space(44);
      const fund = splitOf(row.fund);
      rule();
      y += 15;
      const name = fit(row.fund.name, 360, { bold: true });
      pdf.text(LEFT, y, name, { bold: true });
      if (row.fund.source) pdf.link(LEFT, y - 10, measure(name, { bold: true }), 13, row.fund.source.url);
      if (showMoney) right(money(amountOf(row)));
      y += 6;
      bar(fund, 6);
      y += 16;
      pdf.text(
        LEFT,
        y,
        visibleBuckets(fund).map(({ key, label }) => `${label} ${pct(fund[key])}`).join("   "),
        { size: 8.5, color: SOFT },
      );
      y += 9;
    }

    heading("Most overlap");
    for (const pair of pairs.slice(0, TOP_PAIRS)) {
      space(20);
      rule();
      y += 14;
      pdf.text(LEFT, y, fit(`${shortName(pair.firstName)} + ${shortName(pair.secondName)}`, 340));
      right(`${pct(pair.overlapPct)}, ${plural(pair.commonStocks, "stock")} shared`);
      y += 6;
    }
    if (pairs.length > TOP_PAIRS) {
      space(16);
      y += 10;
      pdf.text(LEFT, y, `Top ${TOP_PAIRS} of ${pairs.length} pairs.`, { size: 8.5, color: SOFT });
    }
  }

  const result = aggregateStockLookthrough(
    rows.map((row) => ({ fundId: row.fund.id, value: weighted ? amountOf(row) : 1 })),
    stocks,
  );
  heading("Biggest stocks");
  for (const stock of result.stocks.slice(0, TOP_STOCKS)) {
    space(20);
    rule();
    y += 14;
    pdf.text(LEFT, y, fit(stock.name, 250));
    if (rows.length > 1) pdf.text(LEFT + 265, y, `in ${plural(stock.fundCount, "fund")}`, { color: SOFT });
    right(showMoney ? `${money(stock.value)}   ${pct(stock.portfolioPct)}` : pct(stock.portfolioPct));
    y += 6;
  }
  space(16);
  y += 10;
  pdf.text(
    LEFT,
    y,
    `Top ${Math.min(TOP_STOCKS, result.stocks.length)} of ${plural(result.stocks.length, "stock")}. Listed Indian shares only.`,
    { size: 8.5, color: SOFT },
  );

  pdf.onEveryPage((page, pages) => {
    y = PAGE.height - 34;
    pdf.text(LEFT, y, "This is only for analysis, not a recommendation.", { size: 8.5, color: SOFT });
    right(`${page} of ${pages}`, { size: 8.5, color: SOFT });
  });
  return pdf.bytes();
}
