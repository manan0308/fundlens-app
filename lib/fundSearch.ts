import { parseIndianCurrency } from "./lookthrough.ts";
export type SearchableFund = {
  id: string;
  name: string;
  amc: string;
  category: string;
  aliases: string[];
  aumRank?: number;
};
type SearchIndex<T> = {
  rows: { fund: T; names: string[]; haystack: string }[];
  exact: Map<string, T[]>;
};
const indexes = new WeakMap<
  readonly SearchableFund[],
  SearchIndex<SearchableFund>
>();
function indexFor<T extends SearchableFund>(
  funds: readonly T[],
): SearchIndex<T> {
  let index = indexes.get(funds);
  if (!index) {
    const exact = new Map<string, SearchableFund[]>();
    const rows = funds
      .map((fund) => {
        const names = [...new Set([fund.name, ...fund.aliases].map(searchKey))];
        for (const name of names)
          exact.set(name, [...(exact.get(name) ?? []), fund]);
        return {
          fund,
          names,
          haystack: `${names.join(" ")} ${searchKey(fund.amc)} ${searchKey(fund.category)}`,
        };
      })
      .sort((a, b) => (a.fund.aumRank ?? 9999) - (b.fund.aumRank ?? 9999));
    index = { rows, exact };
    indexes.set(funds, index);
  }
  return index as SearchIndex<T>;
}
export function searchKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(midcap|smallcap|largecap|flexicap|multicap)\b/g, (s) =>
      s.replace("cap", " cap"),
    )
    .replace(/\b(direct|regular|growth|plan|option|idcw)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}
export function searchFunds<T extends SearchableFund>(
  funds: readonly T[],
  query: string,
): T[] {
  const needle = searchKey(query),
    terms = needle.split(" ").filter(Boolean);
  return indexFor(funds)
    .rows.map(({ fund, names, haystack }) => {
      return {
        fund,
        hit: terms.every((term) => haystack.includes(term)),
        score: names.includes(needle)
          ? 2
          : names.some((name) => name.startsWith(needle))
            ? 1
            : 0,
      };
    })
    .filter((row) => row.hit)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.fund.aumRank ?? 9999) - (b.fund.aumRank ?? 9999),
    )
    .map((row) => row.fund);
}
export function matchFund<T extends SearchableFund>(
  funds: readonly T[],
  query: string,
): T | undefined {
  const needle = searchKey(query);
  if (!needle) return undefined;
  const exact = indexFor(funds).exact.get(needle) ?? [];
  if (exact.length === 1) return exact[0];
  const candidates = searchFunds(funds, query);
  return candidates.length === 1 ? candidates[0] : undefined;
}
export function validValue(value: string): number | null {
  const amount = parseIndianCurrency(value);
  return amount !== null &&
    amount >= 0 &&
    amount <= Number.MAX_SAFE_INTEGER / 1000
    ? amount
    : null;
}
export function mergeSelections<
  T extends { fund: { id: string }; value: string },
>(current: readonly T[], incoming: readonly T[]): T[] {
  const result = new Map(current.map((row) => [row.fund.id, { ...row }]));
  for (const row of incoming) {
    const existing = result.get(row.fund.id);
    if (!existing) result.set(row.fund.id, { ...row });
    else if (row.value.trim()) {
      const a = validValue(existing.value),
        b = validValue(row.value);
      // Never silently discard a malformed existing amount during a repeated import.
      if (existing.value.trim() && a === null) continue;
      const combined = String((a ?? 0) + (b ?? 0));
      if (b === null || validValue(combined) === null)
        throw new Error(
          "Combined amount is invalid or too large. Correct it before importing.",
        );
      result.set(row.fund.id, { ...existing, value: combined });
    }
  }
  return [...result.values()];
}
