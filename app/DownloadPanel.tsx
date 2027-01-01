import { FileText, Sheet, X } from "lucide-react";
import { useState } from "react";
import { stockCsv } from "../lib/stockCsv";
import { longDate } from "./format";
import { summaryPdf, type ReportInput } from "./report";

function save(content: BlobPart, type: string, name: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function DownloadPanel({
  asOf,
  ready,
  failed,
  onClose,
  ...data
}: Omit<ReportInput, "includeAmounts" | "asOf"> & {
  asOf: string;
  ready: boolean;
  failed: boolean;
  onClose: () => void;
}) {
  const [hideAmounts, setHideAmounts] = useState(false);
  const [status, setStatus] = useState("");
  const date = longDate(asOf);
  const run = (make: () => void): void => {
    try {
      make();
      setStatus("Download started.");
    } catch (error) {
      console.error(error);
      setStatus("That file could not be made. Please try again.");
    }
  };
  return (
    <section className="panel" aria-label="Download">
      <div className="row-between">
        <h2>Download</h2>
        <button className="icon" aria-label="Close download panel" onClick={onClose}>
          <X size={18} strokeWidth={1.75} />
        </button>
      </div>
      <div className="files">
        <button
          aria-label="PDF summary"
          disabled={!ready}
          onClick={() =>
            run(() =>
              save(
                summaryPdf({ ...data, asOf: date, includeAmounts: !hideAmounts }),
                "application/pdf",
                `fundlens-summary-${asOf}.pdf`,
              ),
            )
          }
        >
          <FileText size={22} strokeWidth={1.75} aria-hidden="true" />
          <span>
            <strong>PDF summary</strong>
            <small>Your split, top overlaps and biggest stocks</small>
          </span>
        </button>
        <button
          aria-label="Excel sheet"
          disabled={!ready}
          onClick={() =>
            run(() =>
              save(
                stockCsv(data.rows, data.stocks, !hideAmounts, date),
                "text/csv;charset=utf-8",
                `fundlens-stocks-${asOf}.csv`,
              ),
            )
          }
        >
          <Sheet size={22} strokeWidth={1.75} aria-hidden="true" />
          <span>
            <strong>Excel sheet</strong>
            <small>Every stock and how much each fund holds</small>
          </span>
        </button>
      </div>
      {data.rows.some((row) => row.value.trim()) && (
        <label className="check">
          <input
            type="checkbox"
            checked={hideAmounts}
            onChange={(event) => setHideAmounts(event.target.checked)}
          />
          Leave out my amounts
        </label>
      )}
      <p role="status">
        {ready
          ? status || "Files are made on your device. Nothing is sent."
          : failed
            ? "The stock holdings could not load. Open the Stocks tab to try again."
            : "Waiting for stock holdings to load."}
      </p>
    </section>
  );
}
