/**
 * Pure portfolio look-through utilities.
 *
 * This module intentionally performs no I/O, storage, network requests, or
 * browser access. It is safe to use in a client component, worker, or server.
 */

export const CAP_BUCKETS = ["large", "mid", "small", "other"] as const;

export type CapBucket = (typeof CAP_BUCKETS)[number];
export type FundScope = "domestic" | "international";
export type MarketCapSplit = Record<CapBucket, number>;

export interface SchemeRecord {
  id: string;
  name: string;
  aliases?: readonly string[];
  amc?: string;
  category?: string;
  scope: FundScope;
  /** Percent of scheme NAV. Values are kept as disclosed; they are not renormalised. */
  marketCap?: Partial<MarketCapSplit>;
  asOf?: string;
  sourceUrl?: string;
}

export interface ParsedPortfolioRow {
  name: string;
  value?: number;
  sourceLine: number;
  raw: readonly string[];
}

export type BulkParseIssueCode = "missing-name" | "invalid-value";

export interface BulkParseIssue {
  sourceLine: number;
  code: BulkParseIssueCode;
  message: string;
  raw: readonly string[];
}

export interface BulkParseResult {
  rows: ParsedPortfolioRow[];
  issues: BulkParseIssue[];
  delimiter: "comma" | "tab" | "line";
  hasHeader: boolean;
  columns: {
    name: number;
    value?: number;
  };
}

export interface SchemeIndex {
  catalog: readonly SchemeRecord[];
  canonical: ReadonlyMap<string, readonly SchemeRecord[]>;
  aliases: ReadonlyMap<string, readonly SchemeRecord[]>;
}

export type SchemeMatch =
  | {
      status: "matched";
      query: string;
      normalizedQuery: string;
      matchedBy: "canonical" | "alias";
      scheme: SchemeRecord;
      candidates: readonly SchemeRecord[];
    }
  | {
      status: "ambiguous";
      query: string;
      normalizedQuery: string;
      matchedBy: "canonical" | "alias";
      candidates: readonly SchemeRecord[];
    }
  | {
      status: "unmatched";
      query: string;
      normalizedQuery: string;
      candidates: readonly SchemeRecord[];
    };

export type ResolvedPortfolioRow =
  | (ParsedPortfolioRow & {
      status: "matched";
      matchedBy: "canonical" | "alias";
      scheme: SchemeRecord;
      candidates: readonly SchemeRecord[];
    })
  | (ParsedPortfolioRow & {
      status: "ambiguous";
      matchedBy: "canonical" | "alias";
      candidates: readonly SchemeRecord[];
    })
  | (ParsedPortfolioRow & {
      status: "unmatched";
      candidates: readonly SchemeRecord[];
    });

export interface PortfolioPosition {
  scheme: SchemeRecord;
  value: number;
  inputName?: string;
  sourceLine?: number;
}

export interface PortfolioCoverage {
  totalRows: number;
  valuedRows: number;
  resolvedRows: number;
  unmatchedRows: number;
  ambiguousRows: number;
  missingValueRows: number;
  invalidValueRows: number;
  domesticRows: number;
  internationalRows: number;
  domesticMissingExposureRows: number;
  resolvedValuePct: number;
  domesticDataPct: number;
  portfolioDataPct: number;
}

export interface PortfolioAggregation {
  totalInputValue: number;
  resolvedValue: number;
  unresolvedValue: number;
  domesticValue: number;
  internationalValue: number;
  domesticCoveredValue: number;
  domesticMissingExposureValue: number;
  /** Rupee contribution from each market-cap bucket. */
  domesticExposureValue: MarketCapSplit;
  /** Bucket values divided by all resolved domestic value. May total below 100 if data is missing. */
  domesticExposurePct: MarketCapSplit;
  /** Bucket values divided only by the disclosed bucket total. Always totals to about 100 when data exists. */
  coveredDomesticExposurePct: MarketCapSplit;
  /** Bucket values divided by the full input portfolio, before excluding international/unresolved rows. */
  portfolioExposurePct: MarketCapSplit;
  disclosedDomesticAllocationValue: number;
  /** Domestic value not represented by disclosed buckets; can be slightly negative due to source rounding. */
  domesticAllocationGapValue: number;
  coverage: PortfolioCoverage;
  positions: PortfolioPosition[];
}

export interface AggregateOptions {
  /** Applied to rows without an amount. Useful for equal-weight comparison mode. */
  defaultValue?: number;
}

export interface PortfolioAnalysis extends PortfolioAggregation {
  parsed: BulkParseResult;
  resolvedRows: ResolvedPortfolioRow[];
}

const EMPTY_SPLIT = (): MarketCapSplit => ({ large: 0, mid: 0, small: 0, other: 0 });

const NAME_HEADERS = new Set([
  "name",
  "fund",
  "fund name",
  "mutual fund",
  "scheme",
  "scheme name",
  "security",
  "security name",
]);

const VALUE_HEADERS = [
  "current value",
  "current market value",
  "market value",
  "portfolio value",
  "amount",
  "investment value",
  "value",
] as const;

function finiteOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function percentage(numerator: number, denominator: number): number {
  return denominator > 0 ? (numerator / denominator) * 100 : 0;
}

/** Parse Indian-formatted currency, including lakh/crore suffixes. Returns null for invalid input. */
export function parseIndianCurrency(input: string | number | null | undefined): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (input == null) return null;

  let text = input.trim();
  if (!text || /^(?:-|--|—|na|n\/a|null)$/i.test(text)) return null;

  let negative = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1).trim();
  }

  text = text
    .replace(/^(?:inr|rs\.?)\s*/i, "")
    .replace(/^₹\s*/, "")
    .trim();

  const suffix = text.match(/\s*(k|thousand|l|lac|lakh|cr|crore)s?\.?$/i);
  let multiplier = 1;
  if (suffix) {
    const unit = suffix[1].toLowerCase();
    multiplier = unit === "k" || unit === "thousand" ? 1_000 : unit === "cr" || unit === "crore" ? 10_000_000 : 100_000;
    text = text.slice(0, suffix.index).trim();
  }

  // Accept Indian and western grouping, not accidental extra columns or digits.
  if (text.includes(',') && !/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d*)?$/.test(text)) return null;
  const numeric = text.replace(/,/g, "");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(numeric)) return null;

  const value = Number(numeric) * multiplier;
  if (!Number.isFinite(value)) return null;
  return negative ? -Math.abs(value) : value;
}

/** Conservative normalisation for exact canonical/alias matching; it does not perform fuzzy matching. */
export function normalizeSchemeName(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en-IN")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeHeader(input: string): string {
  return normalizeSchemeName(input.replace(/\*/g, "")).replace(/\b(?:inr|rupees)\b/g,'').replace(/\s+/g,' ').trim();
}

function delimiterFor(input: string): "," | "\t" | null {
  let commas = 0;
  let tabs = 0;
  let quoted = false;
  const firstRecord = input.split(/\r?\n/, 1)[0] ?? "";

  for (let index = 0; index < firstRecord.length; index += 1) {
    const character = firstRecord[index];
    if (character === '"') {
      if (quoted && firstRecord[index + 1] === '"') index += 1;
      else quoted = !quoted;
    } else if (!quoted && character === "\t") tabs += 1;
    else if (!quoted && character === ",") commas += 1;
  }

  if (tabs > 0) return "\t";
  if (commas > 0) return ",";
  return null;
}

interface RawRecord {
  cells: string[];
  sourceLine: number;
}

export const MAX_BULK_CHARS = 250_000;
export const MAX_BULK_ROWS = 2_000;

/** Local-only interchange: accept AI Markdown tables, fenced CSV/TSV and lists.
 * Prose is left visible as unmatched input rather than silently interpreted.
 */
export function normalizeBulkInput(input: string): string {
  const clean = (s: string) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').trim();
  return input.replace(/^\uFEFF/, '').split(/\r?\n/)
    .filter((line) => !/^\s*```[^`]*$/.test(line))
    .filter((line) => !/^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line))
    .map((line) => {
      if (/^\s*\|.*\|\s*$/.test(line)) return line.trim().slice(1,-1).split('|').map(clean).join('\t');
      return clean(line.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, ''));
    }).join('\n').trim();
}

function parseRecords(input: string, delimiter: "," | "\t" | null): RawRecord[] {
  if (delimiter == null) {
    return input
      .split(/\r?\n/)
      .map((line, index) => ({ cells: [line.trim()], sourceLine: index + 1 }))
      .filter(({ cells }) => cells[0].length > 0);
  }

  const records: RawRecord[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let recordLine = 1;

  const pushRecord = () => {
    cells.push(field.trim());
    if (cells.some((cell) => cell.length > 0)) records.push({ cells, sourceLine: recordLine });
    cells = [];
    field = "";
    recordLine = line;
  };

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (character === '"') {
      if (quoted && input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      cells.push(field.trim());
      field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && input[index + 1] === "\n") index += 1;
      pushRecord();
      line += 1;
      recordLine = line;
    } else {
      field += character;
      if (character === "\n") line += 1;
    }
  }

  if (field.length > 0 || cells.length > 0) pushRecord();
  return records;
}

/** Remove only accepted records, preserving headers and malformed rows for correction. */
export function remainingBulkInput(input: string, acceptedSourceLines: readonly number[]): string {
  input = normalizeBulkInput(input);
  const delimiter = delimiterFor(input);
  const accepted = new Set(acceptedSourceLines);
  return parseRecords(input, delimiter).filter((r) => !accepted.has(r.sourceLine))
    .map((r) => delimiter === null ? r.cells[0] : r.cells.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(delimiter))
    .join("\n");
}

function valueColumn(headers: readonly string[]): number | undefined {
  for (const preferred of VALUE_HEADERS) {
    const index = headers.indexOf(preferred);
    if (index >= 0) return index;
  }
  return undefined;
}

/** Parse comma-, tab-, or newline-separated fund rows, with or without recognised headers. */
export function parseBulkPortfolio(input: string): BulkParseResult {
  if (input.length > MAX_BULK_CHARS || input.split('\n').length > MAX_BULK_ROWS) {
    return { rows: [], issues: [{sourceLine:1,code:'invalid-value',message:'Paste at most 2,000 rows and 250,000 characters at a time.',raw:[]}], delimiter:'line',hasHeader:false,columns:{name:0} };
  }
  input = normalizeBulkInput(input);
  if ((input.match(/"/g)?.length ?? 0) % 2 !== 0) {
    return { rows: [], issues: [{sourceLine:1,code:'invalid-value',message:'An opening CSV quote has no closing quote. Correct it before importing.',raw:[]}],delimiter:'line',hasHeader:false,columns:{name:0} };
  }
  const delimiter = delimiterFor(input);
  const records = parseRecords(input, delimiter);
  const first = records[0];
  const headers = first?.cells.map(normalizeHeader) ?? [];
  const headerNameColumn = headers.findIndex((header) => NAME_HEADERS.has(header));
  const headerValueColumn = valueColumn(headers);
  const hasHeader = headerNameColumn >= 0;
  if(hasHeader && headerValueColumn===undefined && headers.some(h=>/^(?:invested value|invested amount|cost|cost basis|purchase value)$/.test(h))) {
    return {rows:[],issues:[{sourceLine:first.sourceLine,code:'invalid-value',message:'This table contains invested cost, not current market value. Supply current values, or paste only fund names to explore without amounts.',raw:first.cells}],delimiter:delimiter==='\t'?'tab':delimiter===','?'comma':'line',hasHeader:true,columns:{name:headerNameColumn}};
  }
  const nameColumn = hasHeader ? headerNameColumn : 0;
  const selectedValueColumn = hasHeader ? headerValueColumn : (first?.cells.length ?? 0) > 1 ? 1 : undefined;
  const dataRecords = hasHeader ? records.slice(1) : records;
  const rows: ParsedPortfolioRow[] = [];
  const issues: BulkParseIssue[] = [];

  for (const record of dataRecords) {
    const name = (record.cells[nameColumn] ?? "").trim();
    if (!name) {
      issues.push({
        sourceLine: record.sourceLine,
        code: "missing-name",
        message: "No fund or scheme name was found in this row.",
        raw: record.cells,
      });
      continue;
    }

    // Spreadsheet and hand-written CSV often leave Indian-grouped currency
    // unquoted (for example `Fund,₹1,25,000`). When the value is the final
    // declared column, join the overflow cells back before parsing.
    const valueIsFinalHeader = (hasHeader && selectedValueColumn === headers.length - 1) || (!hasHeader && selectedValueColumn === 1);
    const rawValue =
      selectedValueColumn == null
        ? ""
        : valueIsFinalHeader && record.cells.length > (hasHeader ? headers.length : 2)
          ? record.cells.slice(selectedValueColumn).join(",").trim()
          : (record.cells[selectedValueColumn] ?? "").trim();
    const value = rawValue ? parseIndianCurrency(rawValue) : null;
    if (rawValue && value == null) {
      issues.push({
        sourceLine: record.sourceLine,
        code: "invalid-value",
        message: `Could not parse current value “${rawValue.slice(0,120)}${rawValue.length>120?'…':''}”.`,
        raw: record.cells,
      });
    }

    rows.push({
      name,
      ...(value == null ? {} : { value }),
      sourceLine: record.sourceLine,
      raw: record.cells,
    });
  }

  return {
    rows,
    issues,
    delimiter: delimiter === "\t" ? "tab" : delimiter === "," ? "comma" : "line",
    hasHeader,
    columns: { name: nameColumn, ...(selectedValueColumn == null ? {} : { value: selectedValueColumn }) },
  };
}

function appendIndex(map: Map<string, SchemeRecord[]>, key: string, scheme: SchemeRecord): void {
  if (!key) return;
  const existing = map.get(key);
  if (existing) {
    if (!existing.some((candidate) => candidate.id === scheme.id)) existing.push(scheme);
  } else {
    map.set(key, [scheme]);
  }
}

export function buildSchemeIndex(catalog: readonly SchemeRecord[]): SchemeIndex {
  const canonical = new Map<string, SchemeRecord[]>();
  const aliases = new Map<string, SchemeRecord[]>();

  for (const scheme of catalog) {
    appendIndex(canonical, normalizeSchemeName(scheme.name), scheme);
    for (const alias of scheme.aliases ?? []) appendIndex(aliases, normalizeSchemeName(alias), scheme);
  }

  return { catalog, canonical, aliases };
}

export function matchScheme(query: string, catalogOrIndex: readonly SchemeRecord[] | SchemeIndex): SchemeMatch {
  const index = Array.isArray(catalogOrIndex) ? buildSchemeIndex(catalogOrIndex) : (catalogOrIndex as SchemeIndex);
  const normalizedQuery = normalizeSchemeName(query);
  const canonical = index.canonical.get(normalizedQuery) ?? [];

  if (canonical.length === 1) {
    return { status: "matched", query, normalizedQuery, matchedBy: "canonical", scheme: canonical[0], candidates: canonical };
  }
  if (canonical.length > 1) {
    return { status: "ambiguous", query, normalizedQuery, matchedBy: "canonical", candidates: canonical };
  }

  const aliases = index.aliases.get(normalizedQuery) ?? [];
  if (aliases.length === 1) {
    return { status: "matched", query, normalizedQuery, matchedBy: "alias", scheme: aliases[0], candidates: aliases };
  }
  if (aliases.length > 1) {
    return { status: "ambiguous", query, normalizedQuery, matchedBy: "alias", candidates: aliases };
  }
  return { status: "unmatched", query, normalizedQuery, candidates: [] };
}

export function resolvePortfolioRows(
  rows: readonly ParsedPortfolioRow[],
  catalogOrIndex: readonly SchemeRecord[] | SchemeIndex,
): ResolvedPortfolioRow[] {
  const index = Array.isArray(catalogOrIndex) ? buildSchemeIndex(catalogOrIndex) : (catalogOrIndex as SchemeIndex);
  return rows.map((row) => {
    const match = matchScheme(row.name, index);
    if (match.status === "matched") return { ...row, status: "matched", matchedBy: match.matchedBy, scheme: match.scheme, candidates: match.candidates };
    if (match.status === "ambiguous") return { ...row, status: "ambiguous", matchedBy: match.matchedBy, candidates: match.candidates };
    return { ...row, status: "unmatched", candidates: [] };
  });
}

/** Aggregate resolved positions while keeping international funds outside the domestic cap split. */
export function aggregateResolvedPortfolio(
  rows: readonly ResolvedPortfolioRow[],
  options: AggregateOptions = {},
): PortfolioAggregation {
  const domesticExposureValue = EMPTY_SPLIT();
  const positions: PortfolioPosition[] = [];
  let totalInputValue = 0;
  let resolvedValue = 0;
  let unresolvedValue = 0;
  let domesticValue = 0;
  let internationalValue = 0;
  let domesticCoveredValue = 0;
  let domesticMissingExposureValue = 0;
  let valuedRows = 0;
  let resolvedRows = 0;
  let unmatchedRows = 0;
  let ambiguousRows = 0;
  let missingValueRows = 0;
  let invalidValueRows = 0;
  let domesticRows = 0;
  let internationalRows = 0;
  let domesticMissingExposureRows = 0;

  for (const row of rows) {
    if (row.status === "ambiguous") ambiguousRows += 1;
    else if (row.status === "unmatched") unmatchedRows += 1;
    else {
      resolvedRows += 1;
      if (row.scheme.scope === "international") internationalRows += 1;
      else {
        domesticRows += 1;
        if (!row.scheme.marketCap) domesticMissingExposureRows += 1;
      }
    }

    const value = row.value ?? options.defaultValue;
    if (value == null) {
      missingValueRows += 1;
      continue;
    }
    if (!Number.isFinite(value) || value < 0) {
      invalidValueRows += 1;
      continue;
    }

    valuedRows += 1;
    totalInputValue += value;
    if (row.status !== "matched") {
      unresolvedValue += value;
      continue;
    }

    resolvedValue += value;
    positions.push({ scheme: row.scheme, value, inputName: row.name, sourceLine: row.sourceLine });

    if (row.scheme.scope === "international") {
      internationalValue += value;
      continue;
    }

    domesticValue += value;
    if (!row.scheme.marketCap) {
      domesticMissingExposureValue += value;
      continue;
    }

    domesticCoveredValue += value;
    for (const bucket of CAP_BUCKETS) {
      domesticExposureValue[bucket] += value * (finiteOrZero(row.scheme.marketCap[bucket]) / 100);
    }
  }

  const disclosedDomesticAllocationValue = CAP_BUCKETS.reduce((sum, bucket) => sum + domesticExposureValue[bucket], 0);
  const domesticExposurePct = EMPTY_SPLIT();
  const coveredDomesticExposurePct = EMPTY_SPLIT();
  const portfolioExposurePct = EMPTY_SPLIT();

  for (const bucket of CAP_BUCKETS) {
    domesticExposurePct[bucket] = percentage(domesticExposureValue[bucket], domesticValue);
    coveredDomesticExposurePct[bucket] = percentage(domesticExposureValue[bucket], disclosedDomesticAllocationValue);
    portfolioExposurePct[bucket] = percentage(domesticExposureValue[bucket], totalInputValue);
  }

  return {
    totalInputValue,
    resolvedValue,
    unresolvedValue,
    domesticValue,
    internationalValue,
    domesticCoveredValue,
    domesticMissingExposureValue,
    domesticExposureValue,
    domesticExposurePct,
    coveredDomesticExposurePct,
    portfolioExposurePct,
    disclosedDomesticAllocationValue,
    domesticAllocationGapValue: domesticValue - disclosedDomesticAllocationValue,
    coverage: {
      totalRows: rows.length,
      valuedRows,
      resolvedRows,
      unmatchedRows,
      ambiguousRows,
      missingValueRows,
      invalidValueRows,
      domesticRows,
      internationalRows,
      domesticMissingExposureRows,
      resolvedValuePct: percentage(resolvedValue, totalInputValue),
      domesticDataPct: percentage(domesticCoveredValue, domesticValue),
      portfolioDataPct: percentage(internationalValue + domesticCoveredValue, totalInputValue),
    },
    positions,
  };
}

export function aggregateDomesticPortfolio(positions: readonly PortfolioPosition[]): PortfolioAggregation {
  const rows: ResolvedPortfolioRow[] = positions.map((position, index) => ({
    name: position.inputName ?? position.scheme.name,
    value: position.value,
    sourceLine: position.sourceLine ?? index + 1,
    raw: [position.inputName ?? position.scheme.name, String(position.value)],
    status: "matched",
    matchedBy: "canonical",
    scheme: position.scheme,
    candidates: [position.scheme],
  }));
  return aggregateResolvedPortfolio(rows);
}

export function analyzePortfolio(
  input: string,
  catalogOrIndex: readonly SchemeRecord[] | SchemeIndex,
  options: AggregateOptions = {},
): PortfolioAnalysis {
  const parsed = parseBulkPortfolio(input);
  const resolvedRows = resolvePortfolioRows(parsed.rows, catalogOrIndex);
  return { parsed, resolvedRows, ...aggregateResolvedPortfolio(resolvedRows, options) };
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Export matched position contributions. No data is written or downloaded by this function. */
export function exportPortfolioAnalysisCsv(aggregation: PortfolioAggregation): string {
  const header = [
    "Scheme",
    "AMC",
    "Category",
    "Scope",
    "Value",
    "Large value",
    "Mid value",
    "Small value",
    "Other value",
    "Holdings as of",
    "Source URL",
  ];
  const rows = aggregation.positions.map(({ scheme, value }) => {
    const contribution = (bucket: CapBucket) =>
      scheme.scope === "domestic" ? value * (finiteOrZero(scheme.marketCap?.[bucket]) / 100) : 0;
    return [
      scheme.name,
      scheme.amc ?? "",
      scheme.category ?? "",
      scheme.scope,
      value,
      contribution("large"),
      contribution("mid"),
      contribution("small"),
      contribution("other"),
      scheme.asOf ?? "",
      scheme.sourceUrl ?? "",
    ];
  });

  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
