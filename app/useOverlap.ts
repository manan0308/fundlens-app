import { useEffect, useState } from "react";
import {
  pairwiseStockOverlap,
  type FundOverlap,
  type FundStockRecord,
} from "../lib/stockLookthrough";

const MAIN_THREAD_LIMIT = 20;
type WorkerReply = { pairs: FundOverlap[]; error?: string };

/** Pair overlaps for the loaded funds. Large selections run in a worker. */
export function useOverlap(funds: FundStockRecord[]): {
  pairs: FundOverlap[];
  pending: boolean;
} {
  const [state, setState] = useState<{
    funds: FundStockRecord[];
    pairs: FundOverlap[];
  }>({ funds: [], pairs: [] });
  useEffect(() => {
    if (funds.length < 2) return;
    let cancelled = false;
    let worker: Worker | undefined;
    const ids = funds.map((fund) => fund.id);
    const finish = (pairs: FundOverlap[]): void => {
      if (!cancelled) setState({ funds, pairs });
    };
    const calculateHere = (): void => {
      if (!cancelled) finish(pairwiseStockOverlap(ids, funds));
    };
    const timer = setTimeout(() => {
      if (ids.length <= MAIN_THREAD_LIMIT) return calculateHere();
      try {
        worker = new Worker(
          new URL("../lib/overlap.worker.ts", import.meta.url),
          { type: "module" },
        );
        worker.onmessage = (event: MessageEvent<WorkerReply>) =>
          event.data.error ? calculateHere() : finish(event.data.pairs);
        worker.onerror = () => {
          worker?.terminate();
          calculateHere();
        };
        worker.postMessage({ ids, funds });
      } catch {
        calculateHere();
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [funds]);
  const ready = state.funds === funds;
  return {
    pairs: ready && funds.length > 1 ? state.pairs : [],
    pending: funds.length > 1 && !ready,
  };
}
