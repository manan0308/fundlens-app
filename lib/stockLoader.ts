import { fetchPublicJson, type DataManifest } from "./fundData.ts";
import { validateStocks, type FundStockRecord } from "./stockLookthrough.ts";

type FetchJson = (url: string, signal: AbortSignal) => Promise<unknown>;

// Every portfolio requests the same disclosure bundle. Fund choices are applied
// only in memory, so neither HTTP access logs nor caches reveal selected IDs.
export function createStockLoader(fetchJson: FetchJson = fetchPublicJson) {
  const requests = new Map<string, Promise<FundStockRecord[]>>();
  return async (manifest: DataManifest, ids: readonly string[]) => {
    const wanted = new Set(ids);
    if (!wanted.size) return [];
    const key = manifest.asOf + manifest.stocksUrl;
    let pending = requests.get(key);
    if (!pending) {
      pending = (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
          const data = await fetchJson(manifest.stocksUrl, controller.signal);
          const { funds } = validateStocks(data, manifest.asOf);
          if (funds.length !== manifest.stockFundCount)
            throw new Error("Incomplete disclosure file");
          return funds;
        } finally {
          clearTimeout(timer);
        }
      })();
      requests.set(key, pending);
      void pending.catch(() => requests.delete(key));
    }
    const matched = (await pending).filter(fund => wanted.has(fund.id));
    if (matched.length !== wanted.size) {
      // A valid count alone cannot catch a catalogue from another release.
      if (requests.get(key) === pending) requests.delete(key);
      throw new Error("Incomplete disclosure for selected funds");
    }
    return matched;
  };
}
