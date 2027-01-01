import { validValue } from "../lib/fundSearch";
import type { Bucket, Fund, Selection } from "../lib/fundData";
import type { FundStockRecord } from "../lib/stockLookthrough";

export type Split = Record<Bucket, number>;

/** `phrase` reads inside a sentence. `rgb` matches the colours in styles.css. */
export const buckets: {
  key: Bucket;
  label: string;
  phrase: string;
  rgb: readonly [number, number, number];
}[] = [
  { key: "large", label: "Large cap", phrase: "large cap", rgb: [42, 95, 196] },
  { key: "mid", label: "Mid cap", phrase: "mid cap", rgb: [31, 157, 134] },
  { key: "small", label: "Small cap", phrase: "small cap", rgb: [224, 160, 43] },
  { key: "international", label: "Overseas", phrase: "overseas shares", rgb: [138, 99, 201] },
  { key: "other", label: "Other", phrase: "other holdings", rgb: [220, 220, 220] },
];

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export const money = (n: number): string => rupees.format(n);
export const pct = (n: number): string =>
  n > 0 && n < 0.05 ? "<0.1%" : `${n.toFixed(1)}%`;
export const plural = (n: number, word: string): string =>
  `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;
export const amountOf = (row: Selection): number => validValue(row.value) ?? 0;
export const shortName = (name: string): string => name.replace(/ Fund$/, "");
export const splitOf = (fund: Fund): Split => ({
  large: fund.large ?? 0,
  mid: fund.mid ?? 0,
  small: fund.small ?? 0,
  international: fund.international ?? 0,
  other: fund.other ?? 0,
});

/** How much each fund counts for: by amount, or equally while amounts are missing. */
function sharesOf(rows: Selection[], weighted: boolean): number[] {
  const total = rows.reduce((sum, row) => sum + amountOf(row), 0);
  return rows.map((row) => (weighted ? amountOf(row) / total : 1 / rows.length));
}

/**
 * Splits "Other" in two. Unlabelled shares are the listed shares a fund reports
 * beyond its large, mid and small cap total. The rest is everything else,
 * including the odd listed holding that has no usable ID.
 */
export function insideOther(
  rows: Selection[],
  stocks: FundStockRecord[],
  weighted: boolean,
): string[] {
  const listed = new Map(stocks.map((fund) => [fund.id, fund.weightCovered]));
  const shares = sharesOf(rows, weighted);
  let unlabelled = 0;
  let rest = 0;
  for (const [i, { fund }] of rows.entries()) {
    const covered = listed.get(fund.id);
    if (covered === undefined) return [];
    const split = splitOf(fund);
    const gap = Math.max(0, covered - split.large - split.mid - split.small);
    unlabelled += gap * shares[i];
    rest += (split.other - gap) * shares[i];
  }
  return [
    ...(unlabelled >= 0.05
      ? [`${pct(unlabelled)} shares with no size label yet, such as new listings`]
      : []),
    ...(rest >= 0.05 ? [`${pct(rest)} cash, bonds, futures, unlisted shares and other items`] : []),
  ];
}

export const visibleBuckets = (split: Split): typeof buckets =>
  buckets.filter(({ key }) => Math.abs(split[key]) >= 0.05);

/** Every fund together, by amount, or in equal parts while amounts are missing. */
export function combinedSplit(rows: Selection[], weighted: boolean): Split {
  const shares = sharesOf(rows, weighted);
  const split: Split = { large: 0, mid: 0, small: 0, international: 0, other: 0 };
  for (const [i, row] of rows.entries()) {
    const fund = splitOf(row.fund);
    for (const { key } of buckets) split[key] += fund[key] * shares[i];
  }
  return split;
}

export function splitSentence(split: Split, together: boolean): string {
  const top = visibleBuckets(split)
    .sort((a, b) => split[b.key] - split[a.key])
    .slice(0, 2)
    .filter(({ key }) => split[key] > 0)
    .map(({ key, phrase }) => `${pct(split[key])} ${phrase}`)
    .join(" and ");
  return `${together ? "Together, you" : "You"} hold ${top}.`;
}

export function longDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}
