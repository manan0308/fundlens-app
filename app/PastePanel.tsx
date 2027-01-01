import { Check, CircleAlert } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import type { Fund, Selection } from "../lib/fundData";
import { matchFund, mergeSelections, validValue } from "../lib/fundSearch";
import { parseBulkPortfolio, remainingBulkInput } from "../lib/lookthrough";
import { money, plural } from "./format";

const REVIEW_LIMIT = 50;

export default function PastePanel({
  funds,
  selections,
  onImport,
  onClose,
}: {
  funds: Fund[];
  selections: Selection[];
  onImport: (rows: Selection[], added: number) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const deferred = useDeferredValue(text);
  const review = useMemo(() => {
    const { rows, issues } = parseBulkPortfolio(deferred);
    const badLines = new Set(issues.map((issue) => issue.sourceLine));
    return {
      issues,
      rows: rows
        .filter((row) => !badLines.has(row.sourceLine))
        .map((row) => {
          const fund = matchFund(funds, row.name);
          const existing = selections.find((s) => s.fund.id === fund?.id);
          const problem = !fund
            ? "No unique match. Use the full fund name."
            : row.value !== undefined && validValue(String(row.value)) === null
              ? "That isn’t an amount."
              : existing?.value.trim() && validValue(existing.value) === null
                ? "Fix this fund’s amount in your list first."
                : "";
          return { ...row, fund, problem };
        }),
    };
  }, [deferred, funds, selections]);
  const ready = review.rows.flatMap((row) =>
    row.fund && !row.problem
      ? [{ line: row.sourceLine, fund: row.fund, value: row.value === undefined ? "" : String(row.value) }]
      : [],
  );
  const unique = new Set(ready.map((row) => row.fund.id)).size;

  const add = (): void => {
    try {
      onImport(
        mergeSelections(selections, ready.map(({ fund, value }) => ({ fund, value }))),
        unique,
      );
    } catch {
      setError("An amount is too large to add up. Correct it and try again.");
      return;
    }
    const left = remainingBulkInput(text, ready.map((row) => row.line));
    if (ready.length === review.rows.length && !review.issues.length) {
      onClose();
      // A long list leaves the page scrolled past the result.
      window.scrollTo({ top: 0 });
    } else setText(left);
  };

  return (
    <section className="panel" aria-label="Paste a list of funds">
      <label htmlFor="paste">
        <strong>Paste your funds</strong>
      </label>
      <small id="paste-help">
        One per line, with the amount if you like. Copying two columns from
        Excel works too. Amounts for the same fund are added together.
      </small>
      <textarea
        id="paste"
        aria-describedby="paste-help"
        rows={5}
        maxLength={250_000}
        // eslint-disable-next-line jsx-a11y/no-autofocus -- Opened by an explicit button press.
        autoFocus
        placeholder={"HDFC Mid Cap Fund, 2 lakh\nSBI Large Cap Fund, 3 lakh"}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setError("");
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      />
      {(review.rows.length > 0 || review.issues.length > 0) && (
        <ul className="review">
          {review.rows.slice(0, REVIEW_LIMIT).map((row) => (
            <li key={row.sourceLine}>
              {row.problem ? (
                <CircleAlert size={18} strokeWidth={1.75} aria-label="Needs attention" />
              ) : (
                <Check size={18} strokeWidth={1.75} aria-label="Matched" />
              )}
              <span>
                {row.fund?.name ?? row.name}
                {row.problem && <small>{row.problem}</small>}
              </span>
              {!row.problem && row.value !== undefined && <span>{money(row.value)}</span>}
            </li>
          ))}
          {review.issues.slice(0, REVIEW_LIMIT).map((issue) => (
            <li key={`issue-${issue.sourceLine}`}>
              <CircleAlert size={18} strokeWidth={1.75} aria-label="Needs attention" />
              <span>
                Line {issue.sourceLine}: {issue.message}
              </span>
            </li>
          ))}
          {review.rows.length > REVIEW_LIMIT && (
            <li>Showing the first {REVIEW_LIMIT}. Every match will be added.</li>
          )}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="links">
        <button
          className="primary"
          disabled={!unique || text !== deferred}
          onClick={add}
        >
          {unique ? `Add ${plural(unique, "fund")}` : "Add funds"}
        </button>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}
