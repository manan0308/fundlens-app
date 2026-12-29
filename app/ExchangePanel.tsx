"use client";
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
      setStatus("Copied. Paste it into your AI chat or spreadsheet.");
    } catch {
      preview.current?.focus();
      preview.current?.select();
      setStatus(
        "Clipboard access is unavailable. Text selected below; press Ctrl+C or ⌘C.",
      );
    }
  }
  return (
    <section className="exchange-panel" aria-label="Copy to AI" aria-live="off">
      <div className="sidebar-heading">
        <h2>Take it to your AI</h2>
        <button
          className="icon-button"
          aria-label="Close AI copy panel"
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </div>
      <p>
        Copy only what you choose. Nothing is sent to an AI service by this app.
      </p>
      <div className="exchange-controls">
        <label>
          Copy format
          <select
            value={format}
            onChange={(e) => {
              setFormat(e.target.value);
              setStatus("");
            }}
          >
            <option value="summary">Analysis with sources</option>
            <option value="list">Fund list for round-trip paste</option>
            <option value="stocks">Complete stock table (TSV)</option>
            <option value="prompt">Prompt to format a list in AI</option>
          </select>
        </label>
        {format !== "prompt" && (
          <label className="check-label">
            <input
              type="checkbox"
              checked={values}
              onChange={(e) => {
                setValues(e.target.checked);
                setStatus("");
              }}
            />
            Include my current values
          </label>
        )}
        <button
          className="primary-button"
          onClick={copy}
          disabled={unavailable}
        >
          {status.startsWith("Copied") ? (
            <Check size={16} />
          ) : (
            <Copy size={16} />
          )}
          Copy text
        </button>
      </div>
      {format === "stocks" && !stocksAvailable && (
        <p className="notice">
          Stock disclosures are loading or unavailable. Retry stock data in the main view if needed.
        </p>
      )}
      {format === "stocks" && (
        <p className="fine-print">
          The table includes all available selected-fund stock rows. Missing
          funds and non-stock assets are not represented. Copy the analysis
          summary for coverage, dates and sources.
        </p>
      )}
      <label className="sr-only" htmlFor="ai-copy-preview">
        AI copy preview
      </label>
      <textarea
        id="ai-copy-preview"
        ref={preview}
        readOnly
        value={
          unavailable
            ? "Select funds or choose the formatting prompt to begin."
            : text
        }
        rows={9}
      />
      <p className="fine-print">
        If you paste values into another AI service, its privacy policy applies.
        Values are off by default.
      </p>
      <p role="status">{status}</p>
    </section>
  );
}
