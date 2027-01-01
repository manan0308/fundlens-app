import { useMemo, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import {
  AI_IMPORT_PROMPT,
  exportAiSummary,
  exportSelection,
  exportStockTable,
} from "../lib/aiExchange";
import type { Selection } from "../lib/fundData";
import type { FundStockRecord } from "../lib/stockLookthrough";

export default function ExchangePanel({
  rows,
  stocks,
  stocksAvailable,
  onClose,
}: {
  rows: Selection[];
  stocks: FundStockRecord[];
  stocksAvailable: boolean;
  onClose: () => void;
}) {
  const [format, setFormat] = useState("summary"),
    [values, setValues] = useState(false),
    [status, setStatus] = useState("");
  const preview = useRef<HTMLTextAreaElement>(null);
  const text = useMemo(
    () =>
      format === "prompt"
        ? AI_IMPORT_PROMPT
        : format === "list"
          ? exportSelection(rows, values)
          : format === "stocks"
            ? exportStockTable(rows, stocks, values)
            : exportAiSummary(rows, stocks, values, stocksAvailable),
    [format, rows, stocks, values, stocksAvailable],
  );
  const unavailable =
    (format !== "prompt" && !rows.length) ||
    (format === "stocks" && !stocksAvailable);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied.");
    } catch {
      preview.current?.focus();
      preview.current?.select();
      setStatus(
        "Your browser blocked copying. The text is selected, so press Ctrl+C or ⌘C.",
      );
    }
  }
  return (
    <section className="panel" aria-label="Copy for AI">
      <div className="row-between">
        <h2>Copy for AI</h2>
        <button
          className="icon"
          aria-label="Close copy panel"
          onClick={onClose}
        >
          <X size={18} strokeWidth={1.75} />
        </button>
      </div>
      <p>
        Paste this into any AI chat or spreadsheet. FundLens doesn’t send it
        anywhere.
      </p>
      <label>
        What to copy
        <select
          value={format}
          onChange={(event) => {
            setFormat(event.target.value);
            setStatus("");
          }}
        >
          <option value="summary">Full summary with sources</option>
          <option value="list">My fund list</option>
          <option value="stocks">Every stock, as a table</option>
          <option value="prompt">A prompt to tidy up a fund list</option>
        </select>
      </label>
      {format !== "prompt" && (
        <label className="check">
          <input
            type="checkbox"
            checked={values}
            onChange={(event) => {
              setValues(event.target.checked);
              setStatus("");
            }}
          />
          Include my amounts
        </label>
      )}
      {format === "stocks" && !stocksAvailable && (
        <small>Stock holdings are still loading or unavailable.</small>
      )}
      <textarea
        aria-label="AI copy preview"
        ref={preview}
        readOnly
        value={unavailable ? "Nothing to copy yet." : text}
        rows={7}
      />
      <div className="links">
        <button className="primary" onClick={copy} disabled={unavailable}>
          {status.startsWith("Copied") ? (
            <Check size={18} strokeWidth={1.75} />
          ) : (
            <Copy size={18} strokeWidth={1.75} />
          )}
          Copy text
        </button>
      </div>
      <p role="status">{status}</p>
    </section>
  );
}
