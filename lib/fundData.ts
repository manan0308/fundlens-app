export const capKeys = [
  "large",
  "mid",
  "small",
  "other",
  "international",
] as const;
export type Bucket = (typeof capKeys)[number];
export type SourceReference = { title: string; url: string; asOf?: string };
export type FundSource = SourceReference & { underlyingSources?: SourceReference[] };
export type Fund = {
  id: string;
  name: string;
  amc: string;
  category: string;
  asOf: string | null;
  status: string;
  aliases: string[];
  aumRank?: number;
  aumCrore?: number;
  isRanked?: boolean;
  isPriorityUniverse?: boolean;
  pendingReason?: string;
  source: FundSource | null;
} & Record<Bucket, number | null>;
export type Selection = { fund: Fund; value: string };
export const hasCaps = (fund: Fund) =>
  fund.status === "verified" &&
  capKeys.every((key) => Number.isFinite(fund[key]));
export function safeSourceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
export function validateCatalogue(
  data: unknown,
  expectedAsOf?: string,
): { funds: Fund[] } {
  if (
    !data ||
    typeof data !== "object" ||
    !("funds" in data) ||
    !Array.isArray(data.funds) ||
    !data.funds.length ||
    data.funds.length > 10000
  )
    throw new Error("Invalid catalogue");
  const ids = new Set<string>();
  for (const f of data.funds) {
    if (
      !f ||
      typeof f.id !== "string" ||
      !f.id ||
      ids.has(f.id) ||
      ![f.name, f.amc, f.category].every((v) => typeof v === "string") ||
      !Array.isArray(f.aliases) ||
      !f.aliases.every((v: unknown) => typeof v === "string")
    )
      throw new Error("Invalid fund identity");
    ids.add(f.id);
    if (f.source && !safeSourceUrl(f.source.url))
      throw new Error("Invalid source URL");
    if (f.source?.underlyingSources &&
        (!Array.isArray(f.source.underlyingSources) ||
         f.source.underlyingSources.length !== 1 ||
         f.source.underlyingSources.some((s: SourceReference) => !safeSourceUrl(s.url) || s.asOf !== f.asOf)))
      throw new Error("Invalid underlying source");
    if (f.status !== "pending" && f.status !== "verified")
      throw new Error("Invalid fund status");
    if (
      f.status === "verified" &&
      (!hasCaps(f) ||
        Math.abs(capKeys.reduce((n, k) => n + f[k], 0) - 100) > 0.15 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(f.asOf ?? "") ||
        !Number.isFinite(Date.parse(f.asOf)))
    )
      throw new Error("Invalid cap allocation");
    if (
      f.status === "verified" &&
      ((expectedAsOf && f.asOf !== expectedAsOf) ||
        capKeys.some((k) => f[k] < (k === "other" ? -100 : 0) || f[k] > 100.15))
    )
      throw new Error("Cap snapshot date or range mismatch");
  }
  return data as { funds: Fund[] };
}

export type DataManifest = {
  catalogueUrl: string;
  stocksUrl: string;
  asOf: string;
  stockFundCount: number;
  classificationAsOf?: string;
  classificationUrl?: string;
};
export function validateManifest(data: unknown): DataManifest {
  const m = data as DataManifest;
  if (
    !m ||
    !/^\/data\/runtime\/catalogue-[a-f0-9]{16}\.json$/.test(m.catalogueUrl) ||
    !/^\/data\/runtime\/stocks-[a-f0-9]{16}\.json$/.test(m.stocksUrl) ||
    !Number.isInteger(m.stockFundCount) ||
    m.stockFundCount < 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(m.asOf) ||
    !Number.isFinite(Date.parse(m.asOf)) ||
    new Date(m.asOf).toISOString().slice(0, 10) !== m.asOf ||
    (m.classificationAsOf !== undefined &&
      // Market caps from the same day, or an earlier AMFI half-year list.
      m.classificationAsOf !== m.asOf &&
      (!/^\d{4}-(06-30|12-31)$/.test(m.classificationAsOf) || m.classificationAsOf >= m.asOf)) ||
    (m.classificationUrl !== undefined && !safeSourceUrl(m.classificationUrl)) ||
    "stockFiles" in m
  )
    throw new Error("Invalid snapshot manifest");
  return m;
}
export async function fetchPublicJson(
  url: string,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch("." + url, { signal, credentials: "omit", redirect: "error" });
  if (!response.ok) throw new Error("Disclosure file unavailable");
  return response.json();
}
