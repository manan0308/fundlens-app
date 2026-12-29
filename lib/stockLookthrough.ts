import { safeSourceUrl, type FundSource } from "./fundData.ts";

export type StockHolding = {
  isin: string;
  name: string;
  weight: number;
};

export type FundStockRecord = {
  id: string;
  name: string;
  asOf: string;
  status: "verified-listed-equity";
  weightCovered: number;
  holdingCount: number;
  source?: FundSource & { sheet?: string };
  audit?: {
    unquantifiedEquityCount?: number;
    netCurrentAssetsWeight?: number;
    navMarketValue?: number;
    listedSectionTotal?: number;
    unclassifiedListedWeight?: number;
    lookthroughDepth?: number;
    underlyingWeight?: number;
    underlyingIsin?: string;
  };
  holdings: StockHolding[];
};

export type FundOverlap = {
  firstId: string;
  secondId: string;
  firstName: string;
  secondName: string;
  overlapPct: number;
  commonStocks: number;
};

export function validateStocks(
  data: unknown,
  expectedAsOf: string,
): { funds: FundStockRecord[] } {
  const value = data as { asOf: string; funds: FundStockRecord[] };
  if (
    !value ||
    value.asOf !== expectedAsOf ||
    !Array.isArray(value.funds) ||
    value.funds.length > 10000
  )
    throw new Error("Invalid stock snapshot");
  const ids = new Set<string>();
  for (const fund of value.funds) {
    if (
      !fund ||
      typeof fund.id !== "string" ||
      ids.has(fund.id) ||
      fund.asOf !== expectedAsOf ||
      fund.status !== "verified-listed-equity" ||
      !Array.isArray(fund.holdings) ||
      fund.holdingCount !== fund.holdings.length ||
      fund.holdings.length > 10000
    )
      throw new Error("Invalid stock fund");
    ids.add(fund.id);
    let sum = 0;
    for (const h of fund.holdings) {
      if (
        !h ||
        !/^[A-Z]{2}[A-Z0-9]{10}$/.test(h.isin) ||
        typeof h.name !== "string" ||
        !Number.isFinite(h.weight) ||
        h.weight <= 0 ||
        h.weight > 100
      )
        throw new Error("Invalid stock weight");
      sum += h.weight;
    }
    const audit = fund.audit;
    const supportedPayables =
      audit &&
      Number.isFinite(audit.netCurrentAssetsWeight) &&
      audit.netCurrentAssetsWeight! < 0 &&
      Number.isFinite(audit.navMarketValue) &&
      audit.navMarketValue! > 0 &&
      Number.isFinite(audit.listedSectionTotal) &&
      Math.abs(audit.listedSectionTotal! - sum) <= 0.15 &&
      sum + audit.netCurrentAssetsWeight! <= 100.1;
    if (
      !Number.isFinite(fund.weightCovered) ||
      sum > 110 ||
      (sum > 100.1 && !supportedPayables) ||
      Math.abs(sum - fund.weightCovered) > 0.02
    )
      throw new Error("Stock reconciliation failed");
    if (
      fund.source &&
      (!/^https:\/\//.test(fund.source.url) || /[\s<>]/.test(fund.source.url))
    )
      throw new Error("Invalid stock source");
    if (fund.audit?.lookthroughDepth || fund.source?.underlyingSources) {
      const sources = fund.source?.underlyingSources;
      if (fund.audit?.lookthroughDepth !== 1 || !Array.isArray(sources) || sources.length !== 1 ||
          sources.some(s => !safeSourceUrl(s.url) || s.asOf !== expectedAsOf) ||
          !/^INF[A-Z0-9]{9}$/.test(fund.audit?.underlyingIsin ?? "") ||
          !Number.isFinite(fund.audit?.underlyingWeight) || fund.audit.underlyingWeight! <= 0 || fund.audit.underlyingWeight! > 110)
        throw new Error("Invalid ETF look-through provenance");
    }
  }
  return value;
}

/** Common physical-stock allocation: sum of the lower NAV weight per shared ISIN.
 * Not the percentage of stock names, and no investor amounts are assumed.
 * Missing funds are omitted rather than assigned a zero overlap.
 */
export function pairwiseStockOverlap(
  ids: readonly string[],
  funds: readonly FundStockRecord[],
): FundOverlap[] {
  const selected = new Set(ids);
  const sources = funds.filter((f) => selected.has(f.id));
  const weights = new Map(
    sources.map((f) => {
      const byIsin = new Map<string, number>();
      f.holdings.forEach((h) => {
        if (Number.isFinite(h.weight) && h.weight > 0)
          byIsin.set(h.isin, (byIsin.get(h.isin) ?? 0) + h.weight);
      });
      return [f.id, byIsin] as const;
    }),
  );
  const pairs: FundOverlap[] = [];
  for (let i = 0; i < sources.length; i++)
    for (let j = i + 1; j < sources.length; j++) {
      const a = sources[i],
        b = sources[j],
        aw = weights.get(a.id)!,
        bw = weights.get(b.id)!;
      let overlapPct = 0,
        commonStocks = 0;
      aw.forEach((weight, isin) => {
        const other = bw.get(isin);
        if (other !== undefined) {
          overlapPct += Math.min(weight, other);
          commonStocks++;
        }
      });
      pairs.push({
        firstId: a.id,
        secondId: b.id,
        firstName: a.name,
        secondName: b.name,
        overlapPct,
        commonStocks,
      });
    }
  return pairs.sort(
    (a, b) =>
      b.overlapPct - a.overlapPct || a.firstName.localeCompare(b.firstName),
  );
}

export type PortfolioFundValue = {
  fundId: string;
  value: number;
};

export type AggregatedStock = {
  isin: string;
  name: string;
  value: number;
  portfolioPct: number;
  fundCount: number;
  fundIds: string[];
  fundWeights: Record<string, number>;
};

export type StockLookthrough = {
  totalValue: number;
  sourceFundValue: number;
  sourceFundCoveragePct: number;
  knownStockValue: number;
  knownStockExposurePct: number;
  coveredFundCount: number;
  valuedFundCount: number;
  stocks: AggregatedStock[];
};

function pct(numerator: number, denominator: number) {
  return denominator > 0 ? (numerator / denominator) * 100 : 0;
}

function conciseCompanyName(name: string) {
  return name
    .replace(/\bLimited\b/gi, "Ltd.")
    .replace(/\bCorporation\b/gi, "Corp.")
    .replace(/\s+/g, " ")
    .trim();
}

export function aggregateStockLookthrough(
  portfolio: readonly PortfolioFundValue[],
  stockFunds: readonly FundStockRecord[],
): StockLookthrough {
  const merged = new Map<string, number>();
  for (const row of portfolio)
    if (Number.isFinite(row.value) && row.value > 0)
      merged.set(row.fundId, (merged.get(row.fundId) ?? 0) + row.value);
  const valued = [...merged].map(([fundId, value]) => ({ fundId, value }));
  const totalValue = valued.reduce((sum, row) => sum + row.value, 0);
  const sourceByFund = new Map(stockFunds.map((fund) => [fund.id, fund]));
  const aggregate = new Map<
    string,
    {
      isin: string;
      name: string;
      value: number;
      fundIds: Set<string>;
      fundWeights: Record<string, number>;
    }
  >();
  let sourceFundValue = 0;
  let knownStockValue = 0;
  let coveredFundCount = 0;

  for (const position of valued) {
    const fund = sourceByFund.get(position.fundId);
    if (!fund) continue;
    sourceFundValue += position.value;
    coveredFundCount += 1;

    for (const holding of fund.holdings) {
      if (!Number.isFinite(holding.weight) || holding.weight <= 0) continue;
      const contribution = (position.value * holding.weight) / 100;
      knownStockValue += contribution;
      const current = aggregate.get(holding.isin) ?? {
        isin: holding.isin,
        name: conciseCompanyName(holding.name),
        value: 0,
        fundIds: new Set<string>(),
        fundWeights: Object.create(null),
      };
      current.value += contribution;
      current.fundIds.add(position.fundId);
      current.fundWeights[position.fundId] =
        (current.fundWeights[position.fundId] ?? 0) + holding.weight;
      aggregate.set(holding.isin, current);
    }
  }

  const stocks = [...aggregate.values()]
    .map((stock) => ({
      isin: stock.isin,
      name: stock.name,
      value: stock.value,
      portfolioPct: pct(stock.value, totalValue),
      fundCount: stock.fundIds.size,
      fundIds: [...stock.fundIds],
      fundWeights: stock.fundWeights,
    }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  return {
    totalValue,
    sourceFundValue,
    sourceFundCoveragePct: pct(sourceFundValue, totalValue),
    knownStockValue,
    knownStockExposurePct: pct(knownStockValue, totalValue),
    coveredFundCount,
    valuedFundCount: valued.length,
    stocks,
  };
}
