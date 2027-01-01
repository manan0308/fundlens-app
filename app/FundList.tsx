import { X } from "lucide-react";
import { useState } from "react";
import type { Selection } from "../lib/fundData";
import { validValue } from "../lib/fundSearch";
import { money } from "./format";
import ShowMore from "./ShowMore";

const FIRST = 20;

export default function FundList({
  rows,
  total,
  onValue,
  onRemove,
  onClear,
}: {
  rows: Selection[];
  total: number;
  onValue: (id: string, value: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  const [shown, setShown] = useState(FIRST);
  const blank = rows.filter((row) => !row.value.trim()).length;
  const started = blank < rows.length;
  return (
    <section aria-label="Your funds">
      <ul className="funds">
        {rows.slice(0, shown).map(({ fund, value }) => {
          const invalid = value.trim() !== "" && validValue(value) === null;
          return (
            <li key={fund.id}>
              <div className="fund-name">
                <strong>{fund.name}</strong>
                <small>{fund.category}</small>
              </div>
              <label className="amount">
                <span aria-hidden="true">₹</span>
                <input
                  aria-label={`Current value for ${fund.name}`}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? `bad-${fund.id}` : undefined}
                  autoComplete="off"
                  maxLength={40}
                  placeholder="Add amount"
                  value={value}
                  onChange={(event) => onValue(fund.id, event.target.value)}
                />
              </label>
              <button
                className="icon"
                aria-label={`Remove ${fund.name}`}
                onClick={() => onRemove(fund.id)}
              >
                <X size={18} strokeWidth={1.75} />
              </button>
              {invalid && (
                <small className="wide" id={`bad-${fund.id}`}>
                  That isn’t an amount. Try 50000 or 5 lakh.
                </small>
              )}
            </li>
          );
        })}
      </ul>
      <div className="row-between">
        <small role="status">
          {started &&
            (blank
              ? `Add an amount for ${blank} more ${blank === 1 ? "fund" : "funds"} to see where your money sits.`
              : total > 0
                ? `${money(total)} in total`
                : "Enter an amount above zero to see where your money sits.")}
        </small>
        <button className="link" onClick={onClear}>
          Clear all
        </button>
      </div>
      <ShowMore shown={shown} total={rows.length} first={FIRST} onChange={setShown} />
    </section>
  );
}
