import { pairwiseStockOverlap } from "./stockLookthrough";
import type { FundStockRecord } from "./stockLookthrough";
// Only public disclosure records and selected IDs are passed here, never amounts.
self.onmessage = (
  event: MessageEvent<{ ids: string[]; funds: FundStockRecord[] }>,
) => {
  try {
    self.postMessage({
      pairs: pairwiseStockOverlap(event.data.ids, event.data.funds),
    });
  } catch {
    self.postMessage({ error: true });
  }
};
