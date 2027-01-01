import { validValue } from "../lib/fundSearch";
import type { Bucket, Fund, Selection } from "../lib/fundData";

export type Split = Record<Bucket, number>;

export const buckets: { key: Bucket; label: string }[] = [
  { key: "large", label: "Large cap" },
  { key: "mid", label: "Mid cap" },
  { key: "small", label: "Small cap" },
  { key: "international", label: "Overseas" },
  { key: "other", label: "Cash & other" },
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

export function longDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}
